from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.ext.declarative import declarative_base

# =========================
# DATABASE URL
# =========================

DATABASE_URL = (
    "mysql+pymysql://root:12345@localhost/medical_agent"
)

# =========================
# ENGINE
# =========================

engine = create_engine(
    DATABASE_URL
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()
# =========================
# TEST CONNECTION
# =========================

try:
    connection = engine.connect()
    print("Connexion MySQL reussie !")
    connection.close()

except Exception as e:
    print("Erreur connexion MySQL :")
    print(e)