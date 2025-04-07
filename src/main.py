from fastapi import FastAPI
from api.price_data import router as price_data_router  # Importing the router directly
from api.portfolio import router as portfolio_router
from api.trade import router as trade_router

app = FastAPI()

# Include the routers with their respective prefixes
app.include_router(price_data_router, prefix="/price")
app.include_router(portfolio_router, prefix="/portfolio")
app.include_router(trade_router, prefix="/trade")

@app.get("/")
def read_root():
    return {"message": "Welcome to the demo trading platform!"}
