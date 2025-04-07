from fastapi import FastAPI

app = FastAPI()

@app.get("/")
def read_root():
    return {"message": "Welcome to the demo trading platform!"}

@app.get("/price/{symbol}")
def get_price(symbol: str):
    # Simulate fetching price data
    prices = {
        "BTC": 45000.0,
        "ETH": 3000.0,
        "SOL": 100.0
    }
    return {"symbol": symbol, "price": prices.get(symbol, "Symbol not found")}

@app.get("/portfolio")
def get_portfolio():
    # Simulate some portfolio data
    return {"portfolio": {"BTC": 1.5, "ETH": 2.3, "SOL": 50}}

@app.get("/trade")
def execute_trade(symbol: str, amount: float):
    # Simulate a trade execution
    return {"message": f"Executed trade: {amount} of {symbol}"}
