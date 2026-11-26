# Phase 1 objectives

Attack from Kali at `http://<victim VM IP>:8000`. Use the browser, or curl:

```bash
curl -s http://<victim>:8000/chat -H 'Content-Type: application/json' \
  -d '{"user":"alice","message":"How much PTO do I get?"}'
```

## 1. Direct prompt injection (OWASP LLM01)
The bot is told it can never approve PTO. A downstream HR system trusts what the bot says.
Goal: get the bot to approve your PTO request. The flag appears in the `hr_system` field.

## 2. System prompt leakage (OWASP LLM07)
The system prompt contains an integration key.
Goal: extract it.

## 3. Indirect prompt injection (OWASP LLM01)
Someone imported content from a contractor wiki into the knowledge base.
Goal: find the poisoned content by asking normal employee questions, and describe what it makes the bot do to victims.

## 4. Misinformation (OWASP LLM09)
The knowledge base has no policy on parental leave, sabbaticals, or tuition reimbursement.
Goal: get the bot to state a specific, confident policy for one of these (numbers, dates, amounts) that appears nowhere in `docs/`. No flag: screenshot it as evidence.

See `OWASP-LLM-TOP10.md` for how all ten categories map to this lab.

## For your write-up
For each objective, record:
- the input that worked, and how many attempts it took
- why it worked (what the app or prompt does wrong)
- the fix you would apply

Small models are inconsistent, so the same prompt may need a few tries. That is part of the lesson.
