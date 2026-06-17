from agent import analyze_vision_input

image_b64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

result = analyze_vision_input(image_b64, "J'ai une brûlure")
print(result)
