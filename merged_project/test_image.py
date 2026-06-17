import requests

url = "http://127.0.0.1:8000/agent"
image_b64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

payload = {
    "message": "Ceci est un test",
    "image_data": image_b64,
    "nearest_hospitals": []
}

try:
    response = requests.post(url, json=payload)
    print(f"Status Code: {response.status_code}")
    print("Response Text:", response.text)
except Exception as e:
    print("Error:", e)
