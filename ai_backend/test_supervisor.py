import asyncio
import sys
import os

# Add current directory to path
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))

from dotenv import load_dotenv
load_dotenv()

from app.services.agents.supervisor_agent import supervisor_agent

async def run_test():
    context = {
        "user_id": "test_user",
        "institute_id": "inst_123",
        "role": "admin",
    }
    
    goal = "Mera pending research form status batao aur summary do."
    print(f"\n[Test] Submitting Goal: '{goal}'")
    
    result = await supervisor_agent.run(
        user_goal=goal,
        agent_context=context,
    )
    
    print("\n--- MULTI-AGENT EXECUTION RESULT ---")
    print(f"Success: {result.get('success')}")
    print(f"Task ID: {result.get('task_id')}")
    print(f"Response:\n{result.get('response')}")
    print("\nAgent Trace:")
    for trace in result.get('agent_trace', []):
        print(f"  - {trace}")
    print(f"\nBudget Usage: {result.get('budget_usage')}")
    print("------------------------------------")

if __name__ == "__main__":
    asyncio.run(run_test())
