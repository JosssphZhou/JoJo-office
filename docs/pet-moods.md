# Pet moods

Back to the [README](../README.md).

The dog (不理) and the cat (卡皮) can feel what is going on in the office. When this is on, JEV (the decision model the office's dispatcher uses) reads a short summary of the floor and picks each pet's mood, what it does and where it goes. It is **off by default**: the herdr plugin has no JEV, and nothing here runs unless you set `AGENT_OFFICE_PET_JEV=1`.

## What you see

- The cat's name tag shows a mood word; dogs express it through their activity: *Calm*, *Happy*, *Worried*, *Bored*, *Sleepy* or *Excited*.
- A bubble over its head with what it thinks, for 20 seconds after JEV says something new.
- Look at a dog: its hint shows its name, current activity and the E-pat key. The cat’s hint also explains its feeling. Neither hint shows model confidence.
- The pet acts on it. With someone waiting a long time, 不理 goes to that worker's desk and lies down by their feet. After a merge, both pets run a few laps. In the dead of night 卡皮 settles somewhere to sleep.

A pat always comes first, and a worker who newly needs input still sends the dog barking. JEV only decides what the pets do in between.

## Turning it on

| Variable | Effect | Default |
|---|---|---|
| `AGENT_OFFICE_PET_JEV` | Set to `1` to turn it on | unset (off) |
| `OPENROUTER_API_KEY` | The API key for the decisions API | unset |
| `AGENT_OFFICE_PET_JEV_KEY_COMMAND` | A shell command that prints the key (a keychain lookup, say), run once, used when `OPENROUTER_API_KEY` is unset | unset |
| `AGENT_OFFICE_PET_JEV_URL` | The decisions endpoint | `https://openrouter.ai/api/alpha/decisions` |
| `AGENT_OFFICE_PET_JEV_MODEL` | The model | `typesafe/jev-1.13` |

The summary JEV reads holds counts and times only: how many workers are busy, waiting or idle, how long the longest wait is, what came back, merged or failed in the last ten minutes, and how long the boss has been away. It holds no worker names, paths or task text.

## How JEV is asked

JEV answers multiple-choice questions, not prose, so every mood, act and place is on a list, and the pet's thought is a line written in advance for that mood (in `client/features/petmood/words.ts`, in both languages). One request carries six questions, a mood, an act and a place for each pet, and costs about $0.0001.

When it is asked:

- On the first poll, then on a 5-minute routine while the boss is present or someone watches the floor. A cached answer avoids a new request.
- When something happens: a worker has waited more than 5 minutes, a task comes back, a PR merges, a worker's tests go red, or nobody has been on the floor for 30 minutes.
- If `AGENT_OFFICE_PRESENCE_FILE` contains a valid away status and no browser is on that floor, events wait and the routine runs every 30 minutes. A `here` status or someone entering the floor restores normal handling on the next 20-second poll. A missing or damaged presence file keeps normal handling.

How often:

- Never twice within 60 seconds, and at most 30 times an hour per floor.
- Floors with the same state signature share one answer, including a request still in progress. The signature includes the available places and worker ids used for desk targets.
- The building keeps its 30-minute cache in each participating floor’s `.agent-office/petmood-cache.json`. Writes use a temporary file and rename. Restarts reuse unexpired answers without extending their lifetime. Missing or damaged files are cache misses; a write failure leaves the previous file intact and the memory cache working.
- After three failures in a row JEV is left alone for 10 minutes. The server logs that once, and the pets keep to their own random day.
- A mood JEV is less than 25% sure of is ignored.

## Costs and counting

The October 5, 2026 sample estimated about $0.01 per floor per day, or $0.12 for 13 floors, before these savings; shared answers and restart reuse reduce requests, and actual cost depends on activity and the API’s reported usage.

Decision logs appear only when an answer changes; failure and recovery notices still appear once per outage. Log line counts therefore do not count requests. Each floor records its own successful model answers, failed attempts, priced answers and reported dollars in `.agent-office/petmood-usage.json`, grouped by UTC day, retaining 31 days. Cache hits and answers shared from another floor add no usage. Missing prices and failed attempts have unknown cost; compare the totals with provider billing. Without a key, pets keep their ordinary behavior and no HTTP request is made.

For a complete UTC day, sum the `answered`, `failed`, `priced` and `cost` fields for that date across the unique floor directories. The ledger survives restarts, so take a start and end snapshot if you need a rolling 24-hour interval. A damaged ledger starts a new count; an unavailable disk can leave incomplete statistics.

## Where pets can go

Each place comes from the building's layout, so a desk that moves takes the pets with it: a worker's desk (looked up by the worker's id), the elevator doors, the boss's office and the machine room (each only on the floor that has it), the sofa, or where it already is. A floor the overview alone watches keeps the pets in view, so it offers only places inside that.

Code: `src/server/petmood/` (the questions in `jev.ts`, the schedule in `director.ts`, the places in `places.ts`), `Dog.direct` and `Cat.direct`, and `src/client/features/petmood/`.

With `AGENT_OFFICE_DOG_PACK=1`, the lobby companions 大脚 and 菠萝 share the dog’s JEV verdict and expiry without extra API calls. 大脚 is more affectionate; 菠萝 stays calmer when the boss is away. See [大脚和菠萝](dog-pack.md). The dogs have no permanent name tags; their names and activities appear in the interaction hint.
