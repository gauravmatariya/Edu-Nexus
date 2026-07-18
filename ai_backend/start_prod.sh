#!/bin/bash
echo "Starting Edunexus Python AI Engine in Production Mode..."

# Make sure dependencies are installed
# pip install -r requirements.txt

# Start using uvicorn with workers for concurrent execution
# Gunicorn can also be used: gunicorn main:app -w 4 -k uvicorn.workers.UvicornWorker -b 0.0.0.0:8000
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --workers 4
