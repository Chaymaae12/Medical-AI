from agent import run_agent
from database import SessionLocal
from models import Conversation

image_b64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

result = run_agent("J'ai une grosse brûlure !", user_id="test_user", session_id="test_session", image_data=image_b64, nearest_hospitals=[])

bot_response = result["response"]
vision_meta = result.get("vision_meta", {})

print("Vision Meta:", vision_meta)

db = SessionLocal()
try:
    conversation = Conversation(
        user_id="test_user",
        session_id="test_session",
        user_message="test",
        bot_response=bot_response,
        vision_category=vision_meta.get("category"),
        vision_severity=vision_meta.get("severity"),
        vision_confidence=vision_meta.get("confidence"),
        vision_reason=vision_meta.get("decision_reason")
    )
    db.add(conversation)
    db.commit()
    print("DB Insert SUCCESS")
except Exception as e:
    print("DB Insert FAILED:", e)
finally:
    db.close()
