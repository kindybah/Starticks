// Facebook Page calendar for Starticks: 12 weeks, bilingual (English first, then French).
// Times are New York time. `media` paths are relative to marketing/social/facebook/.
// Run `node marketing/social/facebook/calendar.cjs` to rebuild CALENDAR.md and calendar.csv.
// Claims stay to what the app does today. No prices, ratings or user counts.

const V = '../../video/out/';
const img = (n) => [`images/${n}-en.jpg`, `images/${n}-fr.jpg`];
const feb = (...n) => n.map((x) => `images/feb/${x}.jpg`);
const V15 = '../../video/out15/';

module.exports = [
  {
    id: 1, date: '2026-12-28', time: '12:00', type: 'photos', audience: 'Attendees', media: img('flyer-01-discover'),
    en: 'Starticks is live on the App Store 🎉 Concerts, nightlife, food and culture: see what’s on near you and get tickets in a few taps. Search “Starticks” on the App Store or go to starticks.com',
    fr: 'Starticks est disponible sur l’App Store 🎉 Concerts, soirées, gastronomie et culture : découvrez ce qui se passe près de chez vous et réservez en quelques gestes. Cherchez « Starticks » sur l’App Store ou allez sur starticks.com',
    tags: '#Starticks #ThingsToDo #NightOut #SortiesDuSoir',
  },
  {
    id: 2, date: '2026-12-30', time: '19:00', type: 'photos', audience: 'Attendees', media: img('flyer-08-tonight'),
    en: 'New Year’s Eve plans still open? 🥂 Find a party, a concert or a dinner near you and keep your ticket on your phone.',
    fr: 'Toujours rien de prévu pour le Nouvel An ? 🥂 Trouvez une soirée, un concert ou un dîner près de chez vous, avec votre billet dans votre téléphone.',
    tags: '#NYE #NewYearsEve #NouvelAn #Starticks',
  },
  {
    id: 3, date: '2027-01-02', time: '12:00', type: 'reel', audience: 'Attendees', media: [V + 'starticks-attendee-en-40s-9x16.mp4'],
    en: 'Nothing planned tonight? 🎶 Find concerts, nightlife, food and culture near you, and get tickets in a few taps on Starticks. Free on the App Store.',
    fr: 'Rien de prévu ce soir ? La version française arrive samedi prochain 🇫🇷',
    tags: '#Starticks #Concerts #Nightlife #LiveMusic',
  },
  {
    id: 4, date: '2027-01-05', time: '11:00', type: 'photos', audience: 'Organizers', media: img('flyer-03-organizers'),
    en: 'New year, new events. Hosting something in 2027? Create your event in minutes, sell with secure Stripe checkout, scan guests in with your phone and get paid after each event. 👉 organizer.starticks.com',
    fr: 'Nouvelle année, nouveaux événements. Vous organisez quelque chose en 2027 ? Créez votre événement en quelques minutes, vendez avec le paiement sécurisé Stripe, scannez vos invités avec votre téléphone et soyez payé après chaque événement. 👉 organizer.starticks.com',
    tags: '#EventOrganizer #Promoter #Ticketing #Billetterie #Starticks',
  },
  {
    id: 5, date: '2027-01-07', time: '19:00', type: 'photos', audience: 'Attendees', media: img('flyer-05-categories'),
    en: 'Music, nightlife, food & drink, performing arts, sports, family, tech and more. Ten categories, one app. What’s your vibe this weekend? Tell us in the comments 👇',
    fr: 'Musique, vie nocturne, gastronomie, spectacles, sport, famille, tech et plus encore. Dix catégories, une seule app. C’est quoi votre ambiance ce week-end ? Dites-le-nous en commentaire 👇',
    tags: '#ThingsToDo #WeekendPlans #Sorties #Starticks',
  },
  {
    id: 6, date: '2027-01-09', time: '12:00', type: 'reel', audience: 'Attendees', media: [V + 'starticks-attendee-fr-40s-9x16.mp4'],
    en: 'Our promo, en français 🇫🇷 Starticks speaks English and French.',
    fr: 'Rien de prévu ce soir ? 🎶 Concerts, soirées, gastronomie et culture près de chez vous : réservez en quelques gestes sur Starticks. Gratuit sur l’App Store.',
    tags: '#Starticks #SortiesDuSoir #Concerts #VieNocturne',
  },
  {
    id: 7, date: '2027-01-12', time: '11:00', type: 'reel', audience: 'Organizers', media: [V + 'starticks-organizer-en-40s-9x16.mp4'],
    en: 'Hosting an event? Create it in minutes, design tickets people keep, watch sales as they happen and scan guests in at the door. 🎟️ organizer.starticks.com',
    fr: 'Vous organisez un événement ? La version française arrive bientôt 🇫🇷 organizer.starticks.com',
    tags: '#EventPlanning #Promoter #Ticketing #Starticks',
  },
  {
    id: 8, date: '2027-01-14', time: '19:00', type: 'photos', audience: 'Attendees', media: img('flyer-02-tickets'),
    en: 'Your tickets, always in your pocket 📱 One QR code for every guest, buy as a guest with no account needed, and every ticket saved in the app.',
    fr: 'Vos billets, toujours dans votre poche 📱 Un code QR pour chaque invité, achat sans compte, et tous vos billets enregistrés dans l’app.',
    tags: '#Tickets #Billets #Starticks',
  },
  {
    id: 9, date: '2027-01-16', time: '12:00', type: 'photos', audience: 'Everyone', media: img('flyer-07-language'),
    en: 'Your app, your language. Starticks speaks English and French: choose yours the first time you open the app, and switch anytime. Tag a friend who goes out in French 😉',
    fr: 'Votre app, votre langue. Starticks parle français et anglais : choisissez votre langue à la première ouverture, et changez quand vous voulez. Identifiez un ami qui sort en anglais 😉',
    tags: '#Bilingue #Bilingual #Francophone #Starticks',
  },
  {
    id: 10, date: '2027-01-19', time: '11:00', type: 'photos', audience: 'Organizers', media: img('flyer-04-scanner'),
    en: 'No more paper lists at the door. Scan guests in one by one: an instant result (valid or already used), a scan history with every ticket ID, and your team added as door staff.',
    fr: 'Fini les listes papier à l’entrée. Scannez vos invités un par un : résultat immédiat (valide ou déjà utilisé), historique des scans avec chaque numéro de billet, et votre équipe ajoutée à l’accueil.',
    tags: '#EventTech #CheckIn #Organisateur #Starticks',
  },
  {
    id: 11, date: '2027-01-21', time: '11:00', type: 'reel', audience: 'Organizers', media: [V + 'starticks-organizer-fr-40s-9x16.mp4'],
    en: 'Our organizer promo, en français 🇫🇷',
    fr: 'Vous organisez un événement ? Créez-le en quelques minutes, concevez des billets qu’on garde, scannez vos invités à l’entrée et soyez payé après chaque événement. 🎟️ organizer.starticks.com',
    tags: '#Organisateur #Événementiel #Billetterie #Starticks',
  },
  {
    id: 12, date: '2027-01-22', time: '19:00', type: 'photos', audience: 'Attendees', media: img('flyer-06-selling-fast'),
    en: 'Selling fast 🔥 See what’s selling fast near you this weekend, before it sells out. Open Starticks and join the vibes.',
    fr: 'Ça part vite 🔥 Voyez ce qui part vite près de chez vous ce week-end, avant que ce soit complet. Ouvrez Starticks et rejoignez l’ambiance.',
    tags: '#WeekendPlans #SellingFast #Sorties #Starticks',
  },
  {
    id: 13, date: '2027-01-23', time: '11:00', type: 'photos', audience: 'Organizers', media: img('flyer-09-host-tools'),
    en: 'Your event. Your tickets. Your way. Design your own tickets, print tickets for the door, give your team their own roles and get payouts event by event. organizer.starticks.com',
    fr: 'Votre événement. Vos billets. À votre façon. Créez vos propres billets, imprimez des billets pour l’entrée, donnez un rôle à chaque membre de l’équipe et recevez vos versements événement par événement. organizer.starticks.com',
    tags: '#EventOrganizer #Organisateur #Ticketing #Starticks',
  },
  // ---- Month 2: new bilingual graphics (graphics.cjs) and 15-second video cuts ----
  {
    id: 14, date: '2027-01-26', time: '11:00', type: 'photos', audience: 'Organizers', media: feb('tips-0', 'tips-1', 'tips-2', 'tips-3'),
    en: '3 ways to sell out your next event 👉 Swipe. 1) Publish early, then watch sales live. 2) Design tickets people want to keep. 3) Check guests in fast at the door. All in Starticks: organizer.starticks.com',
    fr: '3 façons de remplir votre prochain événement 👉 Glissez. 1) Publiez tôt, puis suivez vos ventes en direct. 2) Créez des billets qu’on a envie de garder. 3) Accueillez vos invités vite, à l’entrée. Tout est dans Starticks : organizer.starticks.com',
    tags: '#EventTips #EventOrganizer #Organisateur #Starticks',
  },
  {
    id: 15, date: '2027-01-28', time: '19:00', type: 'photos', audience: 'Attendees', media: feb('how-1', 'how-2', 'how-3'),
    en: 'How Starticks works, in 3 steps: Find. Book. Go. 🎟️ Search by vibe, date or city, pay securely in a few taps (no account needed), and show your QR ticket at the door.',
    fr: 'Starticks en 3 étapes : Trouvez. Réservez. Sortez. 🎟️ Cherchez par ambiance, date ou ville, payez en quelques gestes (sans compte), et montrez votre billet QR à l’entrée.',
    tags: '#HowItWorks #ThingsToDo #Sorties #Starticks',
  },
  {
    id: 16, date: '2027-01-30', time: '12:00', type: 'photos', audience: 'Everyone', media: feb('this-or-that'),
    en: 'Saturday question: concert or dinner? 🎶🍽️ Tell us in the comments.',
    fr: 'La question du samedi : concert ou dîner ? 🎶🍽️ Dites-le-nous en commentaire.',
    tags: '#ThisOrThat #WeekendVibes #Starticks',
  },
  {
    id: 17, date: '2027-02-02', time: '11:00', type: 'photos', audience: 'Organizers', media: feb('scanner'),
    en: 'Check-in on your phone. Each scan shows valid or already used instantly, keeps a history of every scan, and lets your team work the door with their own role.',
    fr: 'Le contrôle des billets sur votre téléphone. Chaque scan affiche tout de suite valide ou déjà utilisé, garde l’historique de chaque scan, et votre équipe gère l’entrée avec son propre rôle.',
    tags: '#EventTech #CheckIn #Billetterie #Starticks',
  },
  {
    id: 18, date: '2027-02-04', time: '19:00', type: 'photos', audience: 'Attendees', media: feb('weekend'),
    en: 'This weekend? 🌃 Concerts, parties, food and culture near you. Open Starticks and find your plan.',
    fr: 'Ce week-end ? 🌃 Concerts, soirées, gastronomie et culture près de chez vous. Ouvrez Starticks et trouvez votre sortie.',
    tags: '#WeekendPlans #NightOut #Sorties #Starticks',
  },
  {
    id: 19, date: '2027-02-06', time: '12:00', type: 'reel', audience: 'Attendees', media: [V15 + 'starticks-attendee-en-15s-9x16.mp4'],
    en: 'Nothing planned tonight? 15 seconds to see how Starticks works 🎶 Free on the App Store.',
    fr: 'Rien de prévu ce soir ? 15 secondes pour découvrir Starticks 🎶 Gratuit sur l’App Store.',
    tags: '#Starticks #NightOut #Concerts',
  },
  {
    id: 20, date: '2027-02-09', time: '11:00', type: 'photos', audience: 'Organizers', media: feb('studio'),
    en: 'Tickets that look like your event. Start from a preset in the print studio, make it yours, and print tickets for the door. organizer.starticks.com',
    fr: 'Des billets à l’image de votre événement. Partez d’un modèle dans le studio d’impression, personnalisez-le et imprimez vos billets pour l’entrée. organizer.starticks.com',
    tags: '#TicketDesign #EventOrganizer #Organisateur #Starticks',
  },
  {
    id: 21, date: '2027-02-11', time: '19:00', type: 'photos', audience: 'Attendees', media: feb('valentine'),
    en: 'Valentine’s Day is Sunday ❤️ Dinners, concerts and shows near you: find your date night on Starticks before it sells out.',
    fr: 'La Saint-Valentin, c’est dimanche ❤️ Dîners, concerts et spectacles près de chez vous : trouvez votre soirée à deux sur Starticks avant que ce soit complet.',
    tags: '#ValentinesDay #DateNight #SaintValentin #Starticks',
  },
  {
    id: 22, date: '2027-02-13', time: '12:00', type: 'photos', audience: 'Attendees', media: feb('guest'),
    en: 'No account? No problem. Buy as a guest in a few taps, get one QR code per guest, and find every ticket saved in the app.',
    fr: 'Pas de compte ? Pas de souci. Achetez en invité en quelques gestes, un code QR par invité, et tous vos billets enregistrés dans l’app.',
    tags: '#Tickets #Billets #Starticks',
  },
  {
    id: 23, date: '2027-02-16', time: '11:00', type: 'reel', audience: 'Organizers', media: [V15 + 'starticks-organizer-en-15s-9x16.mp4'],
    en: 'Hosting an event? Every event in one dashboard, and check-in at the door with the Starticks app. Start selling today: organizer.starticks.com',
    fr: 'Vous organisez un événement ? Tous vos événements dans un tableau de bord, et le contrôle à l’entrée avec l’app Starticks. organizer.starticks.com',
    tags: '#EventOrganizer #Promoter #Starticks',
  },
  {
    id: 24, date: '2027-02-18', time: '19:00', type: 'photos', audience: 'Attendees', media: feb('follow'),
    en: 'Follow the organizers you love and never miss their next event. See what’s selling fast and explore ten categories on Starticks.',
    fr: 'Suivez vos organisateurs préférés et ne manquez plus leur prochain événement. Voyez ce qui part vite et explorez dix catégories sur Starticks.',
    tags: '#ThingsToDo #Sorties #Starticks',
  },
  {
    id: 25, date: '2027-02-20', time: '12:00', type: 'reel', audience: 'Attendees', media: [V15 + 'starticks-attendee-fr-15s-9x16.mp4'],
    en: 'Our 15-second promo, en français 🇫🇷',
    fr: 'Rien de prévu ce soir ? Trouvez, réservez, sortez avec Starticks 🎶 Gratuit sur l’App Store.',
    tags: '#Starticks #SortiesDuSoir #Concerts',
  },
  // ---- Month 3: categories, organizer tools, St. Patrick's, spring, Francophonie Day ----
  {
    id: 26, date: '2027-02-23', time: '11:00', type: 'photos', audience: 'Organizers', media: feb('spring-org'),
    en: 'Spring events sell early 🌱 If you’re planning something for March, April or May, publish it now so people can save the date and buy early. organizer.starticks.com',
    fr: 'Les événements du printemps se vendent tôt 🌱 Vous préparez quelque chose pour mars, avril ou mai ? Publiez-le maintenant pour que le public réserve tôt. organizer.starticks.com',
    tags: '#EventOrganizer #SpringEvents #Organisateur #Starticks',
  },
  {
    id: 27, date: '2027-02-25', time: '19:00', type: 'photos', audience: 'Attendees', media: feb('cat-a-0', 'cat-a-1', 'cat-a-2', 'cat-a-3', 'cat-a-4'),
    en: 'What’s your vibe? 👉 Swipe through four of our ten categories: music, nightlife, food & drink and performing arts. Which one is you?',
    fr: 'C’est quoi votre ambiance ? 👉 Glissez pour voir quatre de nos dix catégories : musique, vie nocturne, gastronomie et spectacles. Laquelle vous ressemble ?',
    tags: '#ThingsToDo #Music #Nightlife #Sorties #Starticks',
  },
  {
    id: 28, date: '2027-02-27', time: '12:00', type: 'photos', audience: 'Everyone', media: feb('fill-blank'),
    en: 'Finish the sentence: my perfect Friday night is ______ 👇',
    fr: 'Complétez la phrase : mon vendredi soir idéal, c’est ______ 👇',
    tags: '#FridayNight #WeekendVibes #Starticks',
  },
  {
    id: 29, date: '2027-03-02', time: '11:00', type: 'photos', audience: 'Organizers', media: feb('attendees'),
    en: 'Know exactly who’s coming. Tickets sold, check-ins and remaining capacity at a glance, plus every guest in one searchable list you can export.',
    fr: 'Sachez exactement qui vient. Billets vendus, entrées et places restantes en un coup d’œil, et chaque invité dans une liste consultable et exportable.',
    tags: '#EventManagement #GuestList #Organisateur #Starticks',
  },
  {
    id: 30, date: '2027-03-04', time: '19:00', type: 'photos', audience: 'Attendees', media: feb('cat-b-1', 'cat-b-2', 'cat-b-3', 'cat-b-4'),
    en: 'More ways to go out 👉 Swipe: sports & fitness, family days out, community events and hobby workshops. All on Starticks.',
    fr: 'Encore plus de sorties 👉 Glissez : sport, sorties en famille, événements de quartier et ateliers loisirs. Tout est sur Starticks.',
    tags: '#ThingsToDo #FamilyFun #Workshops #Sorties #Starticks',
  },
  {
    id: 31, date: '2027-03-06', time: '12:00', type: 'photos', audience: 'Attendees', media: feb('group'),
    en: 'Going with friends? Buy all the tickets in one order and everyone gets their own QR code at the door. No forwarding screenshots.',
    fr: 'Vous sortez entre amis ? Achetez tous les billets en une seule commande et chacun a son propre code QR à l’entrée. Fini les captures d’écran.',
    tags: '#NightOut #Friends #Sorties #Starticks',
  },
  {
    id: 32, date: '2027-03-09', time: '11:00', type: 'reel', audience: 'Organizers', media: [V15 + 'starticks-organizer-fr-15s-9x16.mp4'],
    en: 'Hosting an event? Our 15-second organizer promo, en français 🇫🇷 organizer.starticks.com',
    fr: 'Vous organisez un événement ? Tous vos événements dans un tableau de bord, et le contrôle à l’entrée avec l’app Starticks. Commencez à vendre aujourd’hui : organizer.starticks.com',
    tags: '#Organisateur #Événementiel #Billetterie #Starticks',
  },
  {
    id: 33, date: '2027-03-11', time: '19:00', type: 'reel', audience: 'Attendees', media: [V + 'starticks-attendee-en-40s-9x16.mp4'],
    en: 'In case you missed it 🎬 Find concerts, nightlife, food and culture near you, and get tickets in a few taps. Free on the App Store.',
    fr: 'Au cas où vous l’auriez manqué 🎬 Concerts, soirées, gastronomie et culture près de chez vous, en quelques gestes. Gratuit sur l’App Store.',
    tags: '#Starticks #NightOut #Concerts',
  },
  {
    id: 34, date: '2027-03-13', time: '12:00', type: 'photos', audience: 'Attendees', media: feb('stpatricks'),
    en: 'St. Patrick’s Day is Wednesday 🍀 Looking for a party, live music or a pub night? Search Starticks and keep your ticket on your phone.',
    fr: 'La Saint-Patrick, c’est mercredi 🍀 Envie d’une soirée, de musique live ou d’un pub ? Cherchez sur Starticks et gardez votre billet dans votre téléphone.',
    tags: '#StPatricksDay #SaintPatrick #NightOut #Starticks',
  },
  {
    id: 35, date: '2027-03-16', time: '11:00', type: 'photos', audience: 'Organizers', media: feb('orders'),
    en: 'Every order in one place. Search any buyer, see what they bought, and export everything to CSV whenever you need it.',
    fr: 'Toutes vos commandes au même endroit. Cherchez un acheteur, voyez ce qu’il a acheté, et exportez tout en CSV quand vous en avez besoin.',
    tags: '#EventOrganizer #Organisateur #Ticketing #Starticks',
  },
  {
    id: 36, date: '2027-03-18', time: '19:00', type: 'photos', audience: 'Attendees', media: feb('spring-att'),
    en: 'Spring starts Saturday 🌷 First weekend of the season: where are you going? Dinners, concerts and shows near you on Starticks.',
    fr: 'Le printemps commence samedi 🌷 Premier week-end de la saison : vous allez où ? Dîners, concerts et spectacles près de chez vous sur Starticks.',
    tags: '#Spring #WeekendPlans #Printemps #Starticks',
  },
  {
    id: 37, date: '2027-03-20', time: '12:00', type: 'photos', audience: 'Everyone', media: feb('francophonie'),
    en: 'Happy International Francophonie Day! Starticks was built in English and French from day one: choose your language when you open the app.',
    fr: 'Bonne Journée internationale de la Francophonie ! Starticks parle français et anglais depuis le premier jour : choisissez votre langue à l’ouverture de l’app.',
    tags: '#Francophonie #JourneeDeLaFrancophonie #Bilingue #Starticks',
  },
  // ---- Organizer recruitment series (Mon/Wed 10:30, Jan 4 – Jan 27) ----
  {
    id: 38, date: '2027-01-04', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-1'),
    en: 'We’re looking for organizers in New York and New Jersey 🎤 Concerts, parties, comedy nights, workshops, food pop-ups, community events: if you host it, you can sell it on Starticks. Start at organizer.starticks.com or send us a message.',
    fr: 'Nous cherchons des organisateurs à New York et dans le New Jersey 🎤 Concerts, soirées, humour, ateliers, pop-ups culinaires, événements de quartier : si vous l’organisez, vous pouvez le vendre sur Starticks. Commencez sur organizer.starticks.com ou écrivez-nous.',
    tags: '#NYCEvents #NJEvents #EventOrganizer #Promoter #Organisateur #Starticks',
  },
  {
    id: 39, date: '2027-01-06', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-2'),
    en: 'Starticks is made for the people who make nights happen: DJs and promoters, venues and bars, comedy and theatre, food pop-ups, workshops, run clubs, community groups and family events. Tag someone who should be selling tickets here 👇',
    fr: 'Starticks est fait pour celles et ceux qui font vivre nos soirées : DJ et promoteurs, salles et bars, humour et théâtre, pop-ups culinaires, ateliers, clubs de course, associations et sorties en famille. Identifiez quelqu’un qui devrait vendre ses billets ici 👇',
    tags: '#EventOrganizer #DJ #Venue #Comedy #Organisateur #Starticks',
  },
  {
    id: 40, date: '2027-01-11', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-3'),
    en: 'From idea to on sale in 5 steps: basics, date and location, details, tickets, publish. You see a live preview of your event card as you go. organizer.starticks.com',
    fr: 'De l’idée à la mise en vente en 5 étapes : l’essentiel, date et lieu, détails, billets, publication. Vous voyez l’aperçu de votre événement en direct pendant la création. organizer.starticks.com',
    tags: '#EventPlanning #Ticketing #Billetterie #Starticks',
  },
  {
    id: 41, date: '2027-01-13', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-4'),
    en: 'Get paid, simply 💸 Buyers pay through secure Stripe checkout, you watch sales as they happen, and each event is paid out to your Stripe account 3 business days after it ends.',
    fr: 'Soyez payé, tout simplement 💸 Vos acheteurs paient via le paiement sécurisé Stripe, vous suivez vos ventes en direct, et chaque événement vous est versé sur votre compte Stripe 3 jours ouvrés après sa fin.',
    tags: '#EventOrganizer #Payouts #Stripe #Organisateur #Starticks',
  },
  {
    id: 42, date: '2027-01-18', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-5'),
    en: 'Two languages, one audience. Your buyers use Starticks in English or French, so your event reaches both communities without a second listing.',
    fr: 'Deux langues, un seul public. Vos acheteurs utilisent Starticks en anglais ou en français : votre événement touche les deux communautés sans deuxième annonce.',
    tags: '#Bilingual #Bilingue #Francophone #EventOrganizer #Starticks',
  },
  {
    id: 43, date: '2027-01-20', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-6'),
    en: 'Your team, your roles. Owner, admin, finance, event manager or door staff: everyone gets their own login and only what their role needs. Door staff can be limited to specific events and just scan.',
    fr: 'Votre équipe, vos rôles. Propriétaire, administrateur, finance, responsable d’événements ou personnel d’accueil : chacun a son propre accès, limité à ce dont il a besoin. Le personnel d’accueil peut être limité à certains événements et ne fait que scanner.',
    tags: '#EventTeam #CheckIn #Organisateur #Starticks',
  },
  {
    id: 44, date: '2027-01-25', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-faq-1', 'rec-faq-2', 'rec-faq-3', 'rec-faq-4'),
    en: 'Organizer FAQ 👉 Swipe for the 4 questions we hear most: accounts, printed tickets, team scanning and payouts. Got another question? Ask in the comments.',
    fr: 'FAQ organisateurs 👉 Glissez pour les 4 questions qu’on nous pose le plus : comptes, billets imprimés, scan en équipe et versements. Une autre question ? Posez-la en commentaire.',
    tags: '#EventOrganizer #FAQ #Organisateur #Starticks',
  },
  {
    id: 45, date: '2027-01-27', time: '10:30', type: 'photos', audience: 'Organizers', media: feb('rec-8'),
    en: 'Planning something for spring? List it now so people can find it early 🌱 Scan the code or go to organizer.starticks.com. Questions? Send us a message.',
    fr: 'Vous préparez quelque chose pour le printemps ? Publiez-le dès maintenant pour qu’on le trouve tôt 🌱 Scannez le code ou allez sur organizer.starticks.com. Des questions ? Écrivez-nous.',
    tags: '#SpringEvents #NYCEvents #EventOrganizer #Organisateur #Starticks',
  },
  // ---- Daily posts: one per day through Mar 31 ----
  ...require('./daily-posts.json'),
].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
