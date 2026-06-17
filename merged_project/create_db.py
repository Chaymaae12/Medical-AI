from database import engine
from models import Base

# =========================
# CREATE TABLES
# =========================

Base.metadata.create_all(bind=engine)

print("✅ Tables créées avec succès !")