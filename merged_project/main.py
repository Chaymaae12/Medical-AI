from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel
from typing import Optional
from jose import jwt, JWTError
import os
import uuid
from dotenv import load_dotenv

# Load env variables
load_dotenv()

from auth import router as auth_router, get_current_user, SECRET_KEY, ALGORITHM
from models import User
from agent import run_agent
from database import SessionLocal
from models import Conversation, SessionState
from rag_utils import ask_rag

# ---------------------------------------------------------------------------
# Optional auth: returns the User if a valid Bearer token is present,
# otherwise returns None (guest access allowed).
# ---------------------------------------------------------------------------
oauth2_optional = OAuth2PasswordBearer(tokenUrl="login", auto_error=False)

def get_optional_user(token: Optional[str] = Depends(oauth2_optional)) -> Optional[User]:
    if not token:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        email: str = payload.get("email")
        if not email:
            return None
        db = SessionLocal()
        user = db.query(User).filter(User.email == email).first()
        db.close()
        return user
    except JWTError:
        return None

app = FastAPI(
    title="Assistant Médical IA - RAG Fusionné"
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)

# Mount static folder
current_dir = os.path.dirname(os.path.abspath(__file__))
static_dir = os.path.join(current_dir, "static")

# Request Model
class UserMessage(BaseModel):
    message: str
    session_id: Optional[str] = None
    image_data: Optional[str] = None
    nearest_hospitals: Optional[list] = None



# Health check
@app.get("/health")
def health_check():
    return {"status": "ok"}

# Stats
@app.get("/stats")
def get_stats():
    db = SessionLocal()
    from sqlalchemy import func
    conv_count = db.query(Conversation).count()
    session_count = db.query(Conversation.session_id).distinct().count()
    alerts_count = db.query(Conversation).filter(Conversation.vision_severity.in_(["élevé", "critique", "high", "critical"])).count()
    db.close()
    return {
        "conversations": conv_count,
        "sessions": session_count,
        "alerts": alerts_count,
        "hospitals": 0
    }

# Chatbot endpoint — auth is OPTIONAL (guests are welcome)
@app.post("/agent")
def agent_chat(data: UserMessage, current_user: Optional[User] = Depends(get_optional_user)):
    user_message = data.message
    session_id = data.session_id

    if not session_id:
        session_id = str(uuid.uuid4())

    # Use the real user id when logged in, fall back to a guest placeholder
    user_id = str(current_user.id) if current_user else "guest"

    result = run_agent(user_message, user_id=user_id, session_id=session_id, image_data=data.image_data, nearest_hospitals=data.nearest_hospitals)
    bot_response = result["response"]
    state = result["state"]
    vision_meta = result.get("vision_meta", {})

    # Persist conversation only for logged-in users
    if current_user:
        db = SessionLocal()
        conversation = Conversation(
            user_id=user_id,
            session_id=session_id,
            user_message=user_message,
            bot_response=bot_response,
            vision_category=vision_meta.get("category"),
            vision_severity=vision_meta.get("severity"),
            vision_confidence=vision_meta.get("confidence"),
            vision_reason=vision_meta.get("decision_reason")
        )
        db.add(conversation)
        db.commit()
        db.close()

    return {
        "response": bot_response,
        "state": state,
        "session_id": session_id,
        "vision_meta": vision_meta
    }

# Get Conversations list — requires login
@app.get("/conversations")
def get_conversations(current_user: Optional[User] = Depends(get_optional_user)):
    if not current_user:
        return []
    db = SessionLocal()
    from sqlalchemy import func
    
    subquery = db.query(
        Conversation.session_id,
        func.min(Conversation.id).label('min_id')
    ).filter(Conversation.user_id == str(current_user.id)).group_by(Conversation.session_id).subquery()
    
    conversations = db.query(Conversation).join(
        subquery, Conversation.id == subquery.c.min_id
    ).order_by(Conversation.timestamp.desc()).all()
    
    db.close()
    
    return [
        {
            "session_id": c.session_id,
            "title": c.user_message[:30] + "..." if len(c.user_message) > 30 else c.user_message,
            "timestamp": c.timestamp
        } for c in conversations if c.session_id
    ]

# Get Conversation Messages — requires login
@app.get("/conversation/{session_id}")
def get_conversation_messages(session_id: str, current_user: Optional[User] = Depends(get_optional_user)):
    if not current_user:
        raise HTTPException(status_code=401, detail="Connexion requise pour accéder à l'historique")
    db = SessionLocal()
    messages = db.query(Conversation).filter(
        Conversation.session_id == session_id,
        Conversation.user_id == str(current_user.id)
    ).order_by(Conversation.timestamp.asc()).all()
    db.close()
    
    if not messages:
        raise HTTPException(status_code=404, detail="Conversation non trouvée")
        
    return [
        {
            "user_message": m.user_message,
            "bot_response": m.bot_response,
            "timestamp": m.timestamp
        } for m in messages
    ]

# Voice Bot Endpoint: Get prompt.txt
@app.get("/api/prompt")
def get_prompt():
    prompt_path = os.path.join(os.path.dirname(__file__), "prompt.txt")
    if not os.path.exists(prompt_path):
        raise HTTPException(
            status_code=500, 
            detail="Could not read prompt.txt file. Make sure it exists in the root folder."
        )
    try:
        with open(prompt_path, "r", encoding="utf-8") as f:
            content = f.read()
        return {"prompt": content}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error reading prompt.txt: {str(e)}")

# Voice Bot Endpoint: RAG Fallback
@app.get("/api/rag")
def get_rag(question: str):
    try:
        response_text = ask_rag(question)
        return {"response": response_text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error querying RAG fallback: {str(e)}")

# Mount the entire static folder at the root (must be after all API routes)
app.mount("/", StaticFiles(directory=static_dir, html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    print("==================================================")
    print(" Combined Medical Assistant & Voice Bot Running!")
    print(" Local URL: http://localhost:8000")
    print("==================================================")
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
