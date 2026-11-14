# Conversations are separate from governed Runs

A Conversation is the Project-scoped surface for continuous human-agent interaction, while Work Items and Runs remain authoritative for governed execution, workspace isolation, and lifecycle state. Advisory turns run with read-only access; explicit promotion binds the Conversation to one draft Work Item, after which governed turns can continue in the same interface without turning ordinary chat into an ungoverned execution path.
