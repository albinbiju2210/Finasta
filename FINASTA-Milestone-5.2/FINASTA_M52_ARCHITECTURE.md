# Conversational actions

Verified 5.1 base 90a51a018ce8eef8a245a365842bbb6526012dd5 on clean main and live origin/main before source edits. Read its handoff and test report and reviewed its UI, local assistant, context, registry, transaction ownership and module services.

src/app/assistant.tsx owns one createSession instance. src/intelligence/conversation.ts stores text replies and insight turns in the existing bounded chats. commands.ts parses input into a Draft and defines operation metadata. queries.ts handles additional local reads. operations.ts resolves references and binds reviewed services to a short-lived execution closure. session.ts coordinates prompts, review and execution. Only the serializable review data stays pending. The closure is rebuilt in the final ownership transaction.

No changes to financial services, native permissions, cloud provider, v8 schema, migrations or backup format. Existing classification and journal rules remain authoritative. No stored assistant conversation or request queue. No network dependency or external payments.
