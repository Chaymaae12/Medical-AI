import requests

url = "http://127.0.0.1:8000/agent"
# Send an emoji in the message
payload = {
    "message": "Ceci est un test 🚑",
}

try:
    response = requests.post(url, json=payload)
    print(f"Status Code: {response.status_code}")
    print("Response Text:", response.text)
except Exception as e:
    print("Error:", e)
