from fastapi import APIRouter
from services.price_data import search_token_from_api  # Import service method

router = APIRouter()

@router.get("/search/{token_query}")
def search_token(token_query: str):
    """
    Endpoint to search for a token by its name using the Solana Tracker API.
    """
    result = search_token_from_api(token_query)  # Call service method
    return result
