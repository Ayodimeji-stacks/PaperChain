import os
import requests
from dotenv import load_dotenv

load_dotenv()

BASE_URL = os.getenv("SOLANA_TRACKER_API_URL")
API_KEY = os.getenv("SOLANA_TRACKER_API_KEY")

HEADERS = {
    "x-api-key": API_KEY  # Use x-api-key instead of Authorization
}

def search_token_from_api(token_query: str):
    """
    Fetches token data from the Solana Tracker API based on the token name.
    Returns a list of tokens and their price info, or an error message.
    """
    url = f"{BASE_URL}/search"
    params = {"query": token_query}
    
    try:
        response = requests.get(url, headers=HEADERS, params=params)
        response.raise_for_status()
        data = response.json()

        # Check if the response contains a 'data' key and that it's a list
        if 'data' not in data or not isinstance(data['data'], list):
            return {"error": "Unexpected response format"}

        # Process and return the token data with prices
        tokens = [
            {
                "name": token.get("name"),
                "symbol": token.get("symbol"),
                "price_usd": token.get("priceUsd"),
                "market_cap_usd": token.get("marketCapUsd"),
                "volume_24h": token.get("volume_24h"),
                # Add any other relevant fields here
            }
            for token in data['data']
        ]
        return {"results": tokens}

    except requests.RequestException as e:
        return {"error": str(e)}
