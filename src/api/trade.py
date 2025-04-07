from fastapi import APIRouter

router = APIRouter()

@router.get("/")
def execute_trade(symbol: str, amount: float):
    return {"message": f"Executed trade: {amount} of {symbol}"}
