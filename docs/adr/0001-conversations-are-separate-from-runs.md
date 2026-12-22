# Conversations are separate from governed Runs

A Conversation is the Project-scoped surface for continuous human-agent interaction, while Work Items and Runs remain authoritative for governed execution, workspace isolation, and lifecycle state. Idea and Planning Turns run with read-only access, and other Project Conversations use the permission the human chooses for each Turn; explicit promotion binds the Conversation to one draft Work Item, after which governed turns can continue in the same interface. Ordinary chat never becomes a governed Run on its own.
