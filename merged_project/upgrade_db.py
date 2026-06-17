from database import engine
from sqlalchemy import text

def upgrade_db():
    try:
        with engine.begin() as conn:
            try:
                conn.execute(text("ALTER TABLE conversations ADD COLUMN session_id VARCHAR(100)"))
                conn.execute(text("CREATE INDEX ix_conversations_session_id ON conversations (session_id)"))
            except Exception:
                pass # Already exists
            try:
                conn.execute(text("ALTER TABLE conversations ADD COLUMN vision_category VARCHAR(50)"))
                conn.execute(text("ALTER TABLE conversations ADD COLUMN vision_severity VARCHAR(50)"))
                conn.execute(text("ALTER TABLE conversations ADD COLUMN vision_confidence FLOAT"))
                conn.execute(text("ALTER TABLE conversations ADD COLUMN vision_reason TEXT"))
            except Exception as e:
                pass
            try:
                conn.execute(text("ALTER TABLE sessions ADD COLUMN session_id VARCHAR(100)"))
                conn.execute(text("CREATE INDEX ix_sessions_session_id ON sessions (session_id)"))
            except Exception as e:
                print(f"Sessions columns error: {e}")
                
        print("Database upgraded successfully.")
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    upgrade_db()
