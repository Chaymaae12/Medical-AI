# agent.py

from rag_utils import ask_rag

# =========================
# DATABASE
# =========================

from database import SessionLocal
from models import SessionState, Conversation
import google.generativeai as genai
from rag_utils import MODEL_NAME_CHAT

# =========================
# INTENT DETECTION
# =========================

import json
import base64

def get_mime_and_data(image_data_uri):
    if "," in image_data_uri:
        header, encoded = image_data_uri.split(",", 1)
        mime_type = header.split(":")[1].split(";")[0]
        return mime_type, base64.b64decode(encoded)
    return "image/jpeg", base64.b64decode(image_data_uri)

def analyze_vision_input(image_data_uri, user_input=""):
    mime_type, data = get_mime_and_data(image_data_uri)
    
    prompt = f"""
Vous êtes un Agent Vision Médical Intelligent.
Analysez l'image fournie et le message de l'utilisateur: "{user_input}".
Vous devez retourner une réponse UNIQUEMENT au format JSON avec les clés exactes suivantes :
- "category": (string) une des valeurs: "burn", "bleeding", "fracture", "choking", "cpr", "medical_document", "blood_analysis", "prescription", "unknown"
- "severity": (string) une des valeurs: "faible", "moyen", "élevé", "critique"
- "requires_hospital": (booléen) true ou false
- "confidence": (float) entre 0 et 1
- "decision_reason": (string) courte explication de votre décision
- "analysis_summary": (string) texte décrivant brièvement ce que vous voyez sur l'image
"""
    model = genai.GenerativeModel("gemini-2.5-flash", generation_config={"response_mime_type": "application/json"})
    try:
        response = model.generate_content([
            prompt,
            {"mime_type": mime_type, "data": data}
        ])
        return json.loads(response.text)
    except Exception as e:
        print("Erreur Vision Agent:", e)
        return {
            "category": "unknown",
            "severity": "faible",
            "requires_hospital": False,
            "confidence": 0.0,
            "decision_reason": str(e),
            "analysis_summary": "Erreur d'analyse."
        }

def format_wow_response(category, raw_protocol_text, vision_meta, nearest_hospitals, image_data_uri, user_input=""):
    mime_type, data = get_mime_and_data(image_data_uri)
    
    hospital_context = ""
    if nearest_hospitals and vision_meta.get("requires_hospital"):
        h = nearest_hospitals[0]
        hospital_context = f"\nHôpital recommandé : {h['name']} (Tél: {h['phone']})"
        
    base_instruction = ""
    if raw_protocol_text:
        base_instruction = f"\nConsigne de sécurité prioritaire issue du protocole : {raw_protocol_text}"
        
    prompt = f"""
Vous êtes l'Agent Présentateur Médical. Votre rôle est de formater une réponse Markdown "WOW" pour l'utilisateur.
Vous disposez des informations suivantes :
Catégorie : {category}
Sévérité : {vision_meta.get('severity')}
Analyse Vision : {vision_meta.get('analysis_summary')}
Raison décision : {vision_meta.get('decision_reason')}
Message utilisateur : {user_input}{base_instruction}{hospital_context}

TÂCHE : Rédigez un rapport médical en format Markdown structuré, très professionnel, propre et sérieux. N'utilisez pas de langage familier.
Les seuls emojis autorisés sont : ⚠️ et 📍. N'utilisez AUCUN autre emoji (pas de 🔍, 🚑, 🔴, etc).
Utilisez des titres Markdown (###), du texte en gras, et des listes pour structurer l'information.

Exemple de format attendu :
### Analysis
[Texte d'analyse ou résumé]

### Severity
[Niveau de sévérité]

### Recommended Action
[Consigne de sécurité prioritaire, le cas échéant]

⚠️ **Important**
Consultez un médecin ou les urgences si les symptômes s'aggravent.

[Si un hôpital est recommandé :]
📍 **Recommended Hospital**
[Nom et infos de l'hôpital]

Ne rajoutez PAS de consignes médicales inventées qui contrediraient la "Consigne de sécurité prioritaire". La consigne de sécurité DOIT être le point central des premiers secours si elle est présente.
S'il s'agit d'un document médical (ordonnance, analyse de sang), résumez les résultats, signalez les valeurs anormales ou expliquez les médicaments clairement.
"""
    model = genai.GenerativeModel("gemini-2.5-flash")
    try:
        response = model.generate_content([
            prompt,
            {"mime_type": mime_type, "data": data}
        ])
        return response.text
    except Exception as e:
        print("Erreur WOW Format:", e)
        return raw_protocol_text if raw_protocol_text else "Erreur de formatage."

def detect_intent(user_input, history=""):
    prompt = f"""
Analysez l'intention de l'utilisateur à partir de son message et de l'historique récent.
Vous devez identifier s'il s'agit d'une URGENCE VITALE IMMÉDIATE ou d'un symptôme courant.
Classifiez l'urgence médicale selon ces catégories strictes (répondez UNIQUEMENT par le mot exact de la catégorie en minuscules, rien d'autre) :
- bleeding (uniquement pour hémorragie importante, saignement grave continu)
- burn (uniquement pour brûlure grave ou très étendue)
- cpr (uniquement pour arrêt cardiaque, personne qui ne respire plus, personne inconsciente)
- choking (uniquement pour étouffement sévère, avalé de travers bloquant la respiration)
- fracture (uniquement pour os cassé, chute grave avec impossibilité de bouger, convulsions)
- none (pour TOUT le reste, questions générales, ET les symptômes courants non vitaux : mal de ventre, mal de tête, toux, fatigue, fièvre, douleur modérée, etc.)

HISTORIQUE:
{history}

MESSAGE UTILISATEUR:
{user_input}

CATÉGORIE:
"""
    model = genai.GenerativeModel(MODEL_NAME_CHAT)
    try:
        response = model.generate_content(prompt)
        intent = response.text.strip().lower()
        if intent in ["bleeding", "burn", "cpr", "choking", "fracture"]:
            return intent
    except Exception:
        pass
    return "none"

# =========================
# FONCTION PRINCIPALE
# =========================

def _run_agent_internal(user_input, user_id="default_user", session_id=None, image_data=None, vision_meta=None):

    if user_input:
        user_input = user_input.lower()
    else:
        user_input = ""

    # =========================
    # DATABASE SESSION
    # =========================

    db = SessionLocal()

    # chercher session utilisateur par session_id
    session_data = db.query(SessionState).filter(
        SessionState.session_id == session_id
    ).first()

    # =========================
    # SI SESSION N'EXISTE PAS
    # =========================

    if not session_data:

        session_data = SessionState(
            session_id=session_id,
            user_id=user_id,
            emergency="none",
            step=0,
            protocol_step=0,
            conscious="none",
            breathing="none"
        )

        db.add(session_data)
        db.commit()
        db.refresh(session_data)

    # =========================
    # CONVERTIR EN DICTIONNAIRE
    # =========================

    state = {
        "step": session_data.step,
        "emergency": session_data.emergency,
        "conscious": session_data.conscious,
        "breathing": session_data.breathing,
        "protocol_step": session_data.protocol_step
    }

    # =========================
    # HISTORIQUE CONVERSATION
    # =========================
    history_str = ""
    if session_id:
        recent_msgs = db.query(Conversation).filter(
            Conversation.session_id == session_id
        ).order_by(Conversation.timestamp.desc()).limit(5).all()
        
        for msg in reversed(recent_msgs):
            history_str += f"Patient: {msg.user_message}\nAssistant: {msg.bot_response}\n"

    # =========================
    # 🚨 DÉTECTION D'URGENCE (VISION OU TEXTE)
    # =========================

    intent = "none"

    if image_data and vision_meta:
        cat = vision_meta.get("category", "unknown")
        
        if cat in ["burn", "bleeding", "fracture", "choking", "cpr"]:
            intent = cat
        elif cat in ["medical_document", "blood_analysis", "prescription"]:
            # We don't trigger the state machine, we return a special placeholder that the wrapper will format
            db.close()
            return {"response": "[DOC_ANALYSIS]", "state": state}
        elif cat == "unknown":
            intent = "none" # RAG will handle it
    else:
        intent = detect_intent(user_input, history_str)

    if intent != "none":
        state["emergency"] = intent
        session_data.emergency = state["emergency"]
        db.commit()

    # =========================
    # 🩸 PROTOCOLE SAIGNEMENT
    # =========================

    if state["emergency"] == "bleeding":

        # étape 0
        if state["protocol_step"] == 0:

            state["protocol_step"] = 1

            session_data.protocol_step = 1
            db.commit()

            db.close()
            return {
                "response": "Appliquez une pression directe sur la plaie.",
                "state": state
            }

        # étape 1
        elif state["protocol_step"] == 1:

            if "continue" in user_input or "beaucoup" in user_input:

                state["protocol_step"] = 2

                session_data.protocol_step = 2
                db.commit()

                db.close()
                return {
                    "response": "Surélevez la zone blessée si possible.",
                    "state": state
                }

            else:

                db.close()
                return {
                    "response": (
                        "Continuez la pression jusqu’à "
                        "l’arrivée des secours."
                    ),
                    "state": state
                }

        # étape 2
        elif state["protocol_step"] == 2:

            if "faible" in user_input or "pale" in user_input:

                state["protocol_step"] = 3

                session_data.emergency = "none"
                session_data.protocol_step = 0
                db.commit()

                db.close()
                return {
                    "response": "Appelez immédiatement les urgences.",
                    "state": state
                }

            else:

                session_data.emergency = "none"
                session_data.protocol_step = 0
                db.commit()

                db.close()
                return {
                    "response": (
                        "Gardez la personne allongée "
                        "et surveillez-la."
                    ),
                    "state": state
                }

    # =========================
    # 🔥 BRÛLURE
    # =========================

    elif state["emergency"] == "burn":
        
        session_data.emergency = "none"
        db.commit()

        db.close()
        return {
            "response": (
                "Refroidissez la brûlure avec de l’eau "
                "pendant 10 minutes."
            ),
            "state": state
        }

    # =========================
    # 😮 ÉTOUFFEMENT
    # =========================

    elif state["emergency"] == "choking":
        
        session_data.emergency = "none"
        db.commit()

        db.close()
        return {
            "response": (
                "La personne peut-elle parler "
                "ou respirer ?"
            ),
            "state": state
        }

    # =========================
    # 🦴 FRACTURE
    # =========================

    elif state["emergency"] == "fracture":
        
        session_data.emergency = "none"
        db.commit()

        db.close()
        return {
            "response": (
                "Immobilisez le membre blessé et "
                "évitez de le bouger. "
                "Appelez les urgences si la douleur "
                "est sévère ou si l’os est visible."
            ),
            "state": state
        }

    # =========================
    # ❤️ ARRÊT RESPIRATOIRE
    # =========================

    elif state["emergency"] == "cpr":

        # étape 0
        if state["step"] == 0:

            state["step"] = 1

            session_data.step = 1
            db.commit()

            db.close()
            return {
                "response": (
                    "Est-ce que la personne "
                    "est consciente ?"
                ),
                "state": state
            }

        # étape 1
        elif state["step"] == 1:

            if "non" in user_input:

                state["conscious"] = False
                state["step"] = 2

                session_data.conscious = "False"
                session_data.step = 2

                db.commit()

                db.close()
                return {
                    "response": "Est-ce qu'elle respire ?",
                    "state": state
                }

            else:

                state["conscious"] = True

                session_data.emergency = "none"
                session_data.step = 0
                session_data.conscious = "none"
                session_data.breathing = "none"

                db.commit()

                db.close()
                return {
                    "response": "Surveillez la personne.",
                    "state": state
                }

        # étape 2
        elif state["step"] == 2:

            if "non" in user_input:

                state["breathing"] = False
                state["step"] = 3

                session_data.emergency = "none"
                session_data.step = 0
                session_data.conscious = "none"
                session_data.breathing = "none"

                db.commit()

                db.close()
                return {
                    "response": (
                        "Appelez les urgences et "
                        "commencez le massage cardiaque."
                    ),
                    "state": state
                }

            else:

                state["breathing"] = True

                session_data.emergency = "none"
                session_data.step = 0
                session_data.conscious = "none"
                session_data.breathing = "none"

                db.commit()

                db.close()
                return {
                    "response": (
                        "Placez la personne en position "
                        "latérale de sécurité."
                    ),
                    "state": state
                }

    # =========================
    # ❓ CAS NON DÉTECTÉ → RAG
    # =========================

    rag_response = ask_rag(user_input, history=history_str)

    # Fermeture session
    db.close()

    db.close()
    return {
        "response": rag_response,
        "state": state
    }

def run_agent(user_input, user_id="default_user", session_id=None, image_data=None, nearest_hospitals=None):
    vision_meta = {}
    if image_data:
        vision_meta = analyze_vision_input(image_data, user_input)
        
    result = _run_agent_internal(user_input, user_id, session_id, image_data, vision_meta)
    
    if image_data:
        cat = vision_meta.get("category", "unknown")
        
        if cat in ["medical_document", "blood_analysis", "prescription"] or result["response"] == "[DOC_ANALYSIS]":
            wow_res = format_wow_response(cat, None, vision_meta, nearest_hospitals, image_data, user_input)
            result["response"] = wow_res
        elif cat in ["burn", "bleeding", "fracture", "choking", "cpr"] or (result.get("state") and result["state"].get("emergency") != "none"):
            # L'urgence est gérée par les protocoles. On habille la réponse.
            wow_res = format_wow_response(cat, result["response"], vision_meta, nearest_hospitals, image_data, user_input)
            result["response"] = wow_res
            
        result["vision_meta"] = vision_meta
        if vision_meta.get("requires_hospital") and nearest_hospitals:
            vision_meta["recommended_hospital"] = nearest_hospitals[0]
            
    return result
