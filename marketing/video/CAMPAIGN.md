# Starticks launch videos: campaign brief

Four 40-second vertical videos (1080×1920, 30 fps, H.264 + AAC, captions burned in):

| File | Audience | Goal | Call to action |
|---|---|---|---|
| `starticks-attendee-en-40s-9x16.mp4` | People who go out (18–40) | App installs | Download on the App Store |
| `starticks-attendee-fr-40s-9x16.mp4` | French speakers | App installs | Téléchargez sur l’App Store |
| `starticks-organizer-en-40s-9x16.mp4` | Promoters, venues, clubs, community hosts | Organizer sign-ups | organizer.starticks.com |
| `starticks-organizer-fr-40s-9x16.mp4` | French-speaking organizers | Organizer sign-ups | organizer.starticks.com |

Rebuild them with `node marketing/video/video.cjs` (wording lives in `video.cjs`, music in `music.py`).

## Why they're built this way

- **Hook in the first 2 seconds.** Most viewers decide in about 2 seconds whether to keep watching, so each video opens on a question the viewer answers in their head: “Nothing planned tonight?” / “Hosting an event?”
- **Captions first.** Most feed video plays muted, so the story works with the sound off. The music is a bonus.
- **One idea per scene, about 5 seconds each.** Each scene shows a real app screen proving the claim: discover → search → selling fast → checkout → ticket.
- **Brand at second 4 and at the end.** The logo lands right after the hook (so even people who drop off see it), and the yellow end card is built for a screenshot.
- **Safe zones.** Text stays out of the top 250 px and bottom 400 px, where TikTok and Reels put their buttons and captions.
- **Two separate stories.** Attendees buy a feeling (going out), organizers buy outcomes (sell out, get paid). Mixing them in one video weakens both.
- **Honest claims only.** Every line is something the app does today. The end cards note that the screens show sample events.

## Scene by scene

### Attendee app

| Time | On screen (EN) | On screen (FR) |
|---|---|---|
| 0–4 s | Nothing planned *tonight?* (concert photo) | Rien de prévu *ce soir ?* |
| 4–8 s | Think again. → starticks logo | Détrompez-vous. → logo |
| 8–13 s | Discover what’s on *near you.* (home screen + category icons) | Découvrez ce qui se passe *près de chez vous.* |
| 13–18 s | Search by vibe. *Music, nightlife, food…* | Cherchez par ambiance. *Musique, soirées, gastronomie…* |
| 18–22 s | 🔥 Selling fast · Catch it *before it sells out.* | 🔥 Ça part vite · Réservez *avant que ce soit complet.* |
| 22–27 s | Tickets in a few taps. *Even as a guest.* | Vos billets en quelques gestes. *Même sans compte.* |
| 27–32 s | Your QR ticket, *always in your pocket.* | Votre billet QR, *toujours dans votre poche.* |
| 32–36 s | In English *& en français.* (language switch) | En français *& in English.* |
| 36–40 s | End card: Find events. Get tickets. · Download on the App Store · starticks.com | Trouvez. Réservez. Sortez. · Téléchargez sur l’App Store |

### Organizer app

| Time | On screen (EN) | On screen (FR) |
|---|---|---|
| 0–4 s | Hosting an *event?* (crowd photo) | Vous organisez *un événement ?* |
| 4–8 s | Sell it out with starticks · for organizers | Faites salle comble avec starticks · organisateurs |
| 8–13 s | Create your event *in minutes.* (create-event screen) | Créez votre événement *en quelques minutes.* |
| 13–18 s | Design tickets *people keep.* (print studio) | Des billets *qu’on a envie de garder.* |
| 18–23 s | Watch your sales *as they happen.* (dashboard) | Suivez vos ventes *en direct.* |
| 23–28 s | Scan guests in, *one by one.* (door scanner) | Scannez vos invités, *un par un.* |
| 28–32 s | Every event, *one dashboard.* (events list) | Tous vos événements, *au même endroit.* |
| 32–36 s | Get paid, *event by event.* Stripe checkout · payouts after each event · printed tickets | Soyez payé, *événement par événement.* |
| 36–40 s | End card: Start selling today. · organizer.starticks.com | Commencez à vendre aujourd’hui. |

## Optional voice-over (record over the same cut)

The timings match the scenes. Record at a natural pace (about 2.5 words per second), and lower the music to about −18 dB under the voice.

**Attendee, EN:** “Nothing planned tonight? Think again. Starticks shows you what’s on near you. Search by vibe — music, nightlife, food. Catch what’s selling fast before it sells out. Get tickets in a few taps, even as a guest. Your QR ticket is always in your pocket. In English and en français. Starticks — find events, get tickets. Download it on the App Store.”

**Attendee, FR:** « Rien de prévu ce soir ? Détrompez-vous. Starticks vous montre ce qui se passe près de chez vous. Cherchez par ambiance : musique, soirées, gastronomie. Réservez ce qui part vite, avant que ce soit complet. Vos billets en quelques gestes, même sans compte. Votre billet QR, toujours dans votre poche. En français et in English. Starticks : trouvez, réservez, sortez. Téléchargez-la sur l’App Store. »

**Organizer, EN:** “Hosting an event? Sell it out with Starticks. Create your event in minutes. Design tickets people keep. Watch your sales as they happen. Scan guests in at the door, one by one. Every event in one dashboard — with secure Stripe checkout and payouts after each event. Start selling today at organizer.starticks.com.”

**Organizer, FR:** « Vous organisez un événement ? Faites salle comble avec Starticks. Créez votre événement en quelques minutes. Des billets qu’on a envie de garder. Suivez vos ventes en direct. Scannez vos invités à l’entrée, un par un. Tous vos événements au même endroit, avec le paiement sécurisé Stripe et un versement après chaque événement. Commencez à vendre aujourd’hui sur organizer.starticks.com. »

## Post copy

**Attendee, EN.** Nothing planned tonight? 🎶 Find concerts, nightlife, food and culture near you, and get tickets in a few taps on Starticks. Free on the App Store. #Starticks #ThingsToDo #NightOut #Concerts #Nightlife #LiveMusic

**Attendee, FR.** Rien de prévu ce soir ? 🎶 Concerts, soirées, gastronomie et culture près de chez vous : réservez en quelques gestes sur Starticks. Gratuit sur l’App Store. #Starticks #SortiesDuSoir #Concerts #VieNocturne #Musique

**Organizer, EN.** Hosting an event? Create it in minutes, design tickets people keep, scan guests in at the door and get paid after each event. Start free at organizer.starticks.com 🎟️ #EventOrganizer #EventPlanning #Promoter #Ticketing #Starticks

**Organizer, FR.** Vous organisez un événement ? Créez-le en quelques minutes, concevez des billets qu’on garde, scannez vos invités à l’entrée et soyez payé après chaque événement. organizer.starticks.com 🎟️ #Organisateur #Événementiel #Billetterie #Starticks

Check before posting: say “Free on the App Store” only if downloading is free (it is today), and “Start free” only if creating an organizer account is free.

## Where to run them, and how

| | Attendee videos | Organizer videos |
|---|---|---|
| Placements | Instagram Reels & Stories, TikTok, YouTube Shorts, Facebook Reels | Instagram/Facebook Reels, LinkedIn (upload as-is or a 1:1 crop), YouTube Shorts |
| Targeting | Ages 18–40 within ~25 mi of your launch city; interests: concerts, nightlife, live music, food festivals | Event organizers, promoters, DJs, venue owners, nightlife/hospitality job titles; lookalikes of your first organizers |
| Objective | App installs (Meta App Promotion / TikTok App Install), optimized for installs, then purchases once you have events | Traffic or Leads to organizer.starticks.com, optimized for sign-ups |
| French version | French-speaking audiences (Quebec, francophone NYC communities, French expats) or language = French | Same |
| Test budget | $20–30/day per language for 7 days, then shift to the winner | $15–25/day for 7 days |

**What to watch**
- **Hold rate:** at least 25% of viewers still watching at 3 seconds. If not, test a new hook.
- **Completion:** at least 15% of viewers reach 40 seconds.
- **Click-through:** at least 0.8%.
- **Cost:** cost per install or per organizer sign-up, by language.

**First tests**
- **A/B hook:** “Nothing planned tonight?” against “Where are you going this weekend?”
- **A 15-second cut:** use 0–8 s plus 27–32 s plus the end card, for Stories.

## Sources and rights

- **Music:** original, synthesized for Starticks in `music.py`. No licensing needed.
- **Photos:** concert and crowd photos from Unsplash (Unsplash License, commercial use allowed).
- **App screens:** captured from the Starticks apps with sample data. Swap in real events as soon as you have them for the most authentic version.
- **Apple:** “App Store” appears as text only; the end card carries the Apple trademark notice. To use the official badge, download it from Apple and follow Apple's guidelines.
