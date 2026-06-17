"""
Migration: ajoute la colonne session_id a la table conversations
"""
from sqlalchemy import create_engine, text, inspect

engine = create_engine("mysql+pymysql://root:12345@localhost/medical_agent")

with engine.connect() as conn:
    inspector = inspect(engine)
    columns = [col["name"] for col in inspector.get_columns("conversations")]

    if "session_id" not in columns:
        conn.execute(text("ALTER TABLE conversations ADD COLUMN session_id VARCHAR(100) NULL"))
        conn.execute(text("CREATE INDEX ix_conversations_session_id ON conversations (session_id)"))
        conn.commit()
        print("✅ Migration OK : colonne session_id ajoutee.")
    else:
        print("ℹ️  La colonne session_id existe deja, rien a faire.")

    result = conn.execute(text("DESCRIBE conversations"))
    print("\nStructure actuelle de la table conversations :")
    for row in result:
        print(" ", row)
