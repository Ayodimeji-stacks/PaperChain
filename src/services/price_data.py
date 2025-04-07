import requests
import os
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

SOLANA_TRACKER_API_URL = os.getenv("SOLANA_TRACKER_API_URL")
API_KEY = os.getenv("API_KEY")  # The key you provided

def fetch_price_data(symbol: str):
    """Fetch the price for the given symbol from Solana Tracker API."""
    url = f"{SOLANA_TRACKER_API_URL}/v1/market/{symbol}/price"
    
    headers = {
        "Authorization": f"Bearer {API_KEY}"
    }
    
    response = requests.get(url, headers=headers)
    
    if response.status_code == 200:
        data = response.json()
        # Example response structure: {"price": 45000.0}
        return data.get("price")
    else:
        return None
