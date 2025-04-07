from fastapi import FastAPI

app = FastAPI()

@app.get("/")
def read_piroot():
    return {"message": "Welcome to the demo trading platform!"}

@app.get("/portfolio")
def get_portfolio():
    # Simulate some portfolio data
    return {"portfolio": {"BTC": 1.5, "ETH": 2.3, "SOL": 50}}

@app.get("/trade")
def execute_trade(symbol: str, amount: float):
    # Simulate a trade execution
    return {"message": f"Executed trade: {amount} of {symbol}"}
