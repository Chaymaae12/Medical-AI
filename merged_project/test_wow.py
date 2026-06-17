from agent import format_wow_response

image_b64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

vision_meta = {
  "category": "burn",
  "severity": "élevé",
  "requires_hospital": True,
  "confidence": 0.95,
  "decision_reason": "test",
  "analysis_summary": "test"
}

try:
    print("Formatting wow response...")
    res = format_wow_response("burn", "Refroidissez...", vision_meta, [], image_b64, "J'ai une brûlure")
    print(res)
except Exception as e:
    import traceback
    traceback.print_exc()
