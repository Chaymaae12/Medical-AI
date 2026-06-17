import re

def fix_agent_leaks():
    with open("agent.py", "r", encoding="utf-8") as f:
        content = f.read()
    
    # We want to replace all 'return {' with 'db.close()\n        return {'
    # ONLY inside the _run_agent_internal function.
    
    # Let's split by 'def _run_agent_internal' and 'def run_agent'
    parts = content.split("def run_agent(")
    
    # In parts[0], we find all returns
    # But wait, there are other returns in get_mime_and_data, analyze_vision_input, ask_rag, etc.
    # So let's only modify returns that are indented by 8 or 12 spaces or 16 spaces and return a dict
    
    new_content = ""
    lines = content.split('\n')
    in_internal = False
    
    for i, line in enumerate(lines):
        if "def _run_agent_internal(" in line:
            in_internal = True
        elif "def run_agent(" in line:
            in_internal = False
            
        if in_internal and line.strip() == "return {":
            # Check if previous line is db.close() or db.commit() 
            # Actually, just add db.close() with the same indentation
            indent = line[:len(line) - len(line.lstrip())]
            if lines[i-1].strip() != "db.close()":
                new_content += indent + "db.close()\n"
        
        new_content += line + "\n"
        
    with open("agent.py", "w", encoding="utf-8") as f:
        f.write(new_content)

fix_agent_leaks()
print("Fixed agent.py")
