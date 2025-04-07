from fastapi import APIRouter

router = APIRouter()

@router.get("/")
def get_portfolio():
    return {"portfolio": {"BTC": 1.5, "ETH": 2.3, "SOL": 50}}
