from database import SessionLocal
from models import Conversation

db = SessionLocal()
try:
    conv = Conversation(
        user_id="test",
        session_id="test",
        user_message="test",
        bot_response="Test avec emoji 🚑"
    )
    db.add(conv)
    db.commit()
    print("Insert succeeded!")
except Exception as e:
    print("Insert failed:", e)
finally:
    db.close()
