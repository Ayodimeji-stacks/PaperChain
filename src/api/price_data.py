from fastapi import APIRouter

router = APIRouter()

@router.get("/{symbol}")
def get_price(symbol: str):
    prices = {"BTC": 45000.0, "ETH": 3000.0, "SOL": 100.0}
    return {"symbol": symbol, "price": prices.get(symbol, "Symbol not found")}
