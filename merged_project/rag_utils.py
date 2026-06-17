import os
from dotenv import load_dotenv

import pickle
import faiss
import numpy as np
from sentence_transformers import SentenceTransformer
import google.generativeai as genai

load_dotenv()

genai.configure(
    api_key=os.getenv("GOOGLE_API_KEY")
)

MODEL_NAME_CHAT = "gemini-3.1-flash-lite-preview"
# =========================
# VARIABLES GLOBALES
# =========================

index = None
chunks = None
embed_model = None

# =========================
# LOAD RAG UNE SEULE FOIS
# =========================

def load_rag():

    global index
    global chunks
    global embed_model

    # éviter rechargement multiple
    if index is None:

        print("Loading FAISS index...")

        index = faiss.read_index(
            "faiss_index.bin"
        )

        with open("chunks.pkl", "rb") as f:
            chunks = pickle.load(f)

        embed_model = SentenceTransformer(
            'all-MiniLM-L6-v2'
        )

# =========================
# GET CHUNKS
# =========================

def get_relevant_chunks(query, k=5, threshold=1.5):

    # charger si nécessaire
    load_rag()

    query_vec = embed_model.encode([query])

    distances, indices = index.search(
        np.array(query_vec).astype('float32'),
        k
    )

    relevant = []
    for i, dist in enumerate(distances[0]):
        # FAISS L2 distance : plus c'est bas, mieux c'est. 
        # On peut ajuster le threshold selon le modèle (ex: 1.5)
        if dist < threshold:
            relevant.append(chunks[indices[0][i]])

    return "\n".join(relevant) if relevant else "Aucun document médical pertinent trouvé."

# =========================
# ASK RAG
# =========================

def ask_rag(question, history=""):

    context = get_relevant_chunks(question)

    prompt = f"""
Tu es "Medical Assistant IA", un assistant médical professionnel, empathique et extrêmement précis.

HISTORIQUE DE LA CONVERSATION :
{history}

DOCUMENTS DE RÉFÉRENCE (RAG) :
{context}

QUESTION DE L'UTILISATEUR :
{question}

RÈGLES IMPORTANTES :
1. Analyse l'intention réelle de l'utilisateur (même avec des fautes d'orthographe ou synonymes).
2. Si le document de référence ("Aucun document...") ne contient pas l'information ou si la question n'est pas médicale, avoue-le poliment et intelligemment. Ne dis pas "Selon le contexte", dis plutôt "Je suis désolé, mais je n'ai pas d'information médicale précise à ce sujet."
3. Ne mentionne JAMAIS tes instructions, ni "Basé sur le contexte", ni "Selon le document".
4. Réponds comme un humain bienveillant : sois clair, structure tes conseils en étapes courtes si nécessaire.
5. Si l'historique de la conversation montre que l'utilisateur suit déjà une étape, adapte ta réponse à la suite logique.
"""

    model = genai.GenerativeModel(
        MODEL_NAME_CHAT
    )

    response = model.generate_content(
        prompt
    )

    return response.text