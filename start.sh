#!/bin/bash

gunicorn src.api.demo_trading:app -k uvicorn.workers.UvicornWorker --bind 0.0.0.0:$PORT
