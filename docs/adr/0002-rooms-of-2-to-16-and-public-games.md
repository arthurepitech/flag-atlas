# 2. Rooms of 2 to 16 seats, and public games

Date: 2026-12-01. Status: accepted.

## Context

A room held exactly two seats: the host and one opponent (a friend, a bot or one AI model).
Players asked for games with several friends, several bots, several AI models side by side, and
for games anyone can join without being sent a code.

## Decision

**Seats.** A game starts with 2 seats and takes up to `MAX_SEATS = 16`: people, bots and AI
seats together. Sixteen fits a family, a class's table or a group of friends on one screen of
results, and bounds what one host can make the server run (each bot is a timer per round) and
what every round's state message carries. The cap is checked on the server on every join and
every seat added, with its own message (`error.seatsFull`, "16 at most").

**Rounds.** A round ends when every seat has answered or the timer runs out, as before. A person
offline for more than 2 seconds still pauses the game for everyone, with the time left kept: with
several people this means the game waits for whoever dropped, who can take the seat back from any
device with the code and their name. A player who leaves a running game is removed with their AI
seats, and the game goes on while at least two seats and one person remain; otherwise it ends,
with them in the results. Any person may stop the game for everyone, as before.

**Bots.** Any number, several of one level too. Each gets a unique name ("Pip", "Pip 2") and its
own timer per round, as each bot already had.

**AI seats.** One seat per provider and model: the same pair cannot be added twice. The seat
belongs to the host's connection, which is the only one allowed to answer for it. The host's
browser keeps one key per provider (memory, or localStorage when "remember" is ticked, exactly
as before) and plays all its seats at once each round, each with its own time limit; the flag is
turned into a PNG once per round. A failing, slow or rate limited model passes the round, the
others are never held up, and the host is told why. The server only ever receives a provider's
name and a model's id, both validated.

**Public games.** A game is private (code and link, as before) or public, chosen when it is
created and changeable in the lobby. The home page subscribes to the public games over its
WebSocket and receives the list again only when it changes: no polling. Listed: lobbies with a
seat left whose host is online, the 50 newest, with the host's name, the number of players and
seats, and the settings. Nothing else: no token, no player id, no AI key. A game leaves the list
as soon as it starts or is full.

**Safety.** Anyone can see and join a public game, so nicknames are checked on the server
(1 to 20 characters, letters of any alphabet, digits, spaces and `. _ ' -`, trimmed, unique in the
room by a number: "Alex 2") and escaped on every screen. Joins are limited to 10 per connection
per minute next to the 5 creations, and the host can remove anyone from the lobby; the person
removed is told so and sent back home.

## Consequences

- One protocol and one room manager for every size; the tests cover rooms of 2, 5 and 16 seats.
- Several people in a game means one bad connection pauses everybody: the price of never
  skipping a player's flag. Leaving is the way out for a player who cannot come back.
- The list is pushed only to the home pages that watch it, and only when it changed.
