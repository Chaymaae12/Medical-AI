from fastapi import APIRouter, HTTPException, Depends, status
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel
from passlib.context import CryptContext
from jose import jwt, JWTError
from datetime import datetime, timedelta

from database import SessionLocal
from models import User

# =========================
# CONFIG
# =========================

SECRET_KEY = "medical_secret_key"

ALGORITHM = "HS256"

ACCESS_TOKEN_EXPIRE_MINUTES = 60

# =========================
# PASSWORD HASH
# =========================

pwd_context = CryptContext(
    schemes=["bcrypt"],
    deprecated="auto"
)

# =========================
# ROUTER
# =========================

router = APIRouter()

# =========================
# REQUEST MODELS
# =========================

class RegisterRequest(BaseModel):

    username: str
    email: str
    password: str

class LoginRequest(BaseModel):

    email: str
    password: str

# =========================
# HASH PASSWORD
# =========================

def hash_password(password: str):

    return pwd_context.hash(password)

# =========================
# VERIFY PASSWORD
# =========================

def verify_password(
    plain_password,
    hashed_password
):

    return pwd_context.verify(
        plain_password,
        hashed_password
    )

# =========================
# CREATE JWT TOKEN
# =========================

def create_access_token(data: dict):

    to_encode = data.copy()

    expire = datetime.utcnow() + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    to_encode.update({"exp": expire})

    encoded_jwt = jwt.encode(
        to_encode,
        SECRET_KEY,
        algorithm=ALGORITHM
    )

    return encoded_jwt

# =========================
# OAUTH2 SCHEME
# =========================

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="login")

# =========================
# GET CURRENT USER
# =========================

def get_current_user(token: str = Depends(oauth2_scheme)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Impossible de valider les credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        email: str = payload.get("email")
        if email is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception
        
    db = SessionLocal()
    user = db.query(User).filter(User.email == email).first()
    db.close()
    
    if user is None:
        raise credentials_exception
    return user

# =========================
# REGISTER
# =========================

@router.post("/register")

def register(data: RegisterRequest):

    db = SessionLocal()

    # vérifier email existant
    existing_user = db.query(User).filter(
        User.email == data.email
    ).first()

    if existing_user:

        raise HTTPException(
            status_code=400,
            detail="Email déjà utilisé"
        )

    # créer utilisateur
    new_user = User(

        username=data.username,

        email=data.email,

        hashed_password=hash_password(
            data.password
        )
    )

    db.add(new_user)

    db.commit()

    db.refresh(new_user)

    db.close()

    return {
        "message": "Utilisateur créé avec succès"
    }

# =========================
# LOGIN
# =========================

@router.post("/login")

def login(data: LoginRequest):

    db = SessionLocal()

    user = db.query(User).filter(
        User.email == data.email
    ).first()

    if not user:

        raise HTTPException(
            status_code=401,
            detail="Email incorrect"
        )

    # vérifier mot de passe
    if not verify_password(
        data.password,
        user.hashed_password
    ):

        raise HTTPException(
            status_code=401,
            detail="Mot de passe incorrect"
        )

    # créer token
    access_token = create_access_token(
        data={
            "user_id": user.id,
            "email": user.email
        }
    )

    return {

        "access_token": access_token,

        "token_type": "bearer"
    }

