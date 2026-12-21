"""Generate a new, isolated CODEX_HOME for the VS Code integration test."""
import json
import tempfile
import uuid
from pathlib import Path

home = Path(tempfile.mkdtemp(prefix="shelf-test-"))
folder = home / "sessions/2026/12/20"
folder.mkdir(parents=True)
for number in range(29):
    thread = str(uuid.uuid4())
    text = "테스트 질문" if not number else f"샘플 {number}"
    time = f"2026-12-20T10:{number:02}:00"
    events = [
        ("session_meta", dict(id=thread, timestamp=time+".000Z", cwd=str(home),
         originator="codex_vscode", cli_version="0.179.0", source="vscode", model_provider="openai")),
        ("event_msg", dict(type="user_message", message=text, images=[], local_images=[], text_elements=[])),
        ("response_item", dict(type="message", role="user", content=[dict(type="input_text", text=text)])),
    ]
    if number==0:
        parent=thread
    if number>=27:
        events[0][1]["source"]={"subagent":{"thread_spawn":{"parent_thread_id":parent,"depth":1,"agent_nickname":"Maple"+str(number),"agent_role":"explorer"}}}
        events.append(("event_msg",dict(type="agent_message",message="하위 작업 결과")))
        events.append(("event_msg",dict(type="task_complete",turn_id=str(uuid.uuid4()),last_agent_message="하위 작업 결과")))
    if number==0:
        usage=dict(input_tokens=1200, cached_input_tokens=0, output_tokens=100, reasoning_output_tokens=0,total_tokens=1300)
        events.append(("event_msg",dict(type="token_count",info=dict(total_token_usage=usage,last_token_usage=usage,model_context_window=2600),rate_limits=None)))
    with (folder / f"rollout-{time.replace(':','-')}-{thread}.jsonl").open("w") as out:
        for kind, payload in events:
            print(json.dumps(dict(timestamp=time+".000Z", type=kind, payload=payload)),file=out)
print(home)
