from agent import run_agent

image_b64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

try:
    print("Running agent...")
    result = run_agent("Ceci est un test", image_data=image_b64)
    print("Result:", result)
except Exception as e:
    import traceback
    traceback.print_exc()
