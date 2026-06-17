from sqlalchemy import (
    Column,
    Integer,
    String,
    Text,
    DateTime,
    Float
)

from datetime import datetime

from database import Base

# =========================
# TABLE CONVERSATIONS
# =========================

class Conversation(Base):

    __tablename__ = "conversations"

    id = Column(
        Integer,
        primary_key=True,
        index=True
    )

    session_id = Column(String(100), index=True, nullable=True)

    user_id = Column(String(100))

    user_message = Column(Text)

    bot_response = Column(Text)

    response_time = Column(Float)

    timestamp = Column(
        DateTime,
        default=datetime.utcnow
    )

    vision_category = Column(String(50), nullable=True)
    vision_severity = Column(String(50), nullable=True)
    vision_confidence = Column(Float, nullable=True)
    vision_reason = Column(Text, nullable=True)

# =========================
# TABLE SESSIONS
# =========================

class SessionState(Base):

    __tablename__ = "sessions"

    id = Column(
        Integer,
        primary_key=True
    )

    # session (new)
    session_id = Column(String(100), index=True, nullable=True)

    # utilisateur
    user_id = Column(String(100))

    # type urgence
    emergency = Column(String(50))

    # étape CPR
    step = Column(
        Integer,
        default=0
    )

    # étape protocole
    protocol_step = Column(
        Integer,
        default=0
    )

    # conscient ou non
    conscious = Column(String(10))

    # respire ou non
    breathing = Column(String(10))

# =========================
# TABLE USERS
# =========================

class User(Base):

    __tablename__ = "users"

    id = Column(
        Integer,
        primary_key=True,
        index=True
    )

    username = Column(
        String(100),
        unique=True,
        nullable=False
    )

    email = Column(
        String(100),
        unique=True,
        nullable=False
    )

    hashed_password = Column(
        String(255),
        nullable=False
    )

    created_at = Column(
        DateTime,
        default=datetime.utcnow
    )
