from fastapi import FastAPI
from api import price_data, portfolio, trade  # Import routers

app = FastAPI()

app.include_router(price_data.router, prefix="/price")
app.include_router(portfolio.router, prefix="/portfolio")
app.include_router(trade.router, prefix="/trade")

@app.get("/")
def read_root():
    return {"message": "Welcome to the demo trading platform!"}
