# Habit Tracker Glossary

Domain vocabulary for Habit Tracker and its Telegram integration.

## Language

**Installation**:
A single copy of Habit Tracker controlled by one **Owner**, with its own habits, reminders and **Bound chat**.
_Avoid_: Account, instance, tenant

**Owner**:
The one person who controls an **Installation**.
_Avoid_: User, account

**Bound chat**:
The one Telegram chat linked to an **Installation**; reminders arrive there and quick check-ins happen there.
_Avoid_: Linked chat, target chat, recipient

**Bot token**:
The Telegram credential for the **Owner**'s own bot, used by the **Installation** to send and receive Telegram messages.
_Avoid_: API key, secret, bot key

**Bot username**:
The public `@name` of the **Owner**'s bot. Settings shows it instead of the **Bot token** and uses it to build the link that opens the bot in Telegram.
_Avoid_: Bot name, bot login

**Bot connection**:
The pairing of the **Owner**'s **Bot token** with the **Installation**'s **Bound chat**. It is active when the token is saved, the bot is enabled and the chat is bound. Replacing the **Bot token** with another token for the same Telegram bot keeps the **Bound chat**; a different bot starts a new **Bot connection**.
_Avoid_: Integration, session

**Connection state**:
The visible status of the **Bot connection**: not connected, awaiting binding, connected, or failed to start. A failure while the bot runs is also failed to start; an auth failure offers replacing the **Bot token**, other failures offer a retry.
_Avoid_: Status, mode

**Pending restart**:
A saved **Bot connection** change that takes effect only after the app restarts; until then the running bot keeps its previous token, binding and enabled state.
_Avoid_: Unsaved change, reload
