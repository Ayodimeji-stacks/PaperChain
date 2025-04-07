from fastapi import APIRouter
from services.price_data import fetch_price_data

router = APIRouter()

@router.get("/price/{symbol}")
def get_price(symbol: str):
    try:
        price = fetch_price_data(symbol)
        if price is None:
            return {"error": f"Price for {symbol} not found."}
        return {"symbol": symbol, "price": price}
    except Exception as e:
        return {"error": str(e)}
