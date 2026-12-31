'use client'
// The listing editor, restructured as a guided 4-step flow. Fully bilingual —
// French first (most partners work in French); stored VALUES stay canonical
// (day keys, language names, tier ids) while display labels localize.
//
// CONTEXT THAT SHAPES THIS UI: Palmera's customer app is a GROUP booking app —
// friends book an experience together and split the cost. Two consequences:
//  1. The word "group" is reserved for the guests' party. The optionGroups data
//     structure is presented as "Add-ons & choices", never "groups".
//  2. Pricing is shown with a live example of what a party of friends pays and
//     what each person's split is, so partners see their listing the way guests
//     will experience it.
import { getPublishedExperiencesByCompany } from '@/lib/firestore'
import { confirmGoLive } from '@/lib/publish-warning'
import { shownOnFields, shownOnOf } from '@/lib/listing-window'
import OptionExtras from './OptionExtras'
import ListingFrench from './ListingFrench'
import { cleanFrench, frenchForm, frenchGroups } from '@/lib/listing-french'
import { useEffect, useState } from 'react'
import PhotoUpload from './PhotoUpload'
import MenuUpload from './MenuUpload'
import GalleryUpload from './GalleryUpload'
import ListingPreview from './ListingPreview'
import { availabilityFromSchedule } from '@/lib/availability'
import { MAIN_CATEGORIES, subcategoriesFor, classifyListing, legacyCategoryFor, isMainCategoryId, isSubcategoryId, categoryLabel, takesMenu, type MainCategoryId } from '@/lib/categories'
import { useEscape } from '@/lib/use-escape'
import PriceInput from './PriceInput'
import dynamic from 'next/dynamic'
import { mapsLinkFor, parseMapsLink } from '@/lib/maps-link'
import { auth } from '@/lib/firebase'
const MapPinPicker = dynamic(() => import('./MapPinPicker'), { ssr: false })
import { getEnabledCategories, getEnabledCities, getPolicies } from '@/lib/config'
import { useLocale } from '@/lib/use-locale'
import type { Experience, OptionGroup, Option, CancellationTier, ExperienceMode, PriceUnit, ConfirmationType, ScheduleType, SeasonalPrice, OptionGroupKind, CompanyLocation } from '@/lib/schema'
import { getCompany } from '@/lib/firestore'
import { adminApi } from '@/lib/admin-client'
import { DEFAULT_TIER_HOURS } from '@/lib/schema'
import { formatAmount } from '@/lib/money'
import { guestPricesAllowed, optionHasPrice } from '@/lib/listing-options'

type Opt = { id: string; name: string }

const CANCELLATION_TIERS: CancellationTier[] = ['flexible', 'moderate', 'strict', 'firm', 'week', 'two_weeks', 'month', 'non_refundable']

/** Firestore Timestamp (client or admin SDK) -> separate date/time input strings. */
function toDateTimeInputs(ts: unknown): { date: string; time: string } {
  const d = ts && typeof (ts as { toDate?: () => Date }).toDate === 'function' ? (ts as { toDate: () => Date }).toDate() : ts instanceof Date ? ts : null
  if (!d) return { date: '', time: '' }
  const pad = (n: number) => String(n).padStart(2, '0')
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

// Stored values are canonical (English keys) — only the labels localize.
const LANGUAGES = ['French', 'English', 'Wolof', 'Arabic', 'Spanish']
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const M = {
  fr: {
    steps: [
      { title: 'Comment s’appelle votre expérience ?', sub: 'Le nom, la catégorie et la ville' },
      { title: 'Comment les clients paient-ils ?', sub: 'Gratuit ou payant, et le prix' },
      { title: 'Combien de personnes ?', sub: 'Taille du groupe et âge minimum' },
      { title: 'Où et quand ?', sub: 'Le lieu et les disponibilités' },
      { title: 'Montrez-la', sub: 'Photos et description' },
      { title: 'Choix & extras', sub: 'Ce que les clients peuvent ajouter' },
      { title: 'Derniers détails', sub: 'Confirmation et annulation' },
      { title: 'Aperçu et français', sub: 'Ce que verront les clients' },
    ],
    summaryTitle: 'Que voulez-vous modifier ?',
    stepOf: (a: number, b: number) => `Étape ${a}/${b}`,
    previewNote: 'Aperçu approximatif — l’app peut différer légèrement.',
    prevHomeCard: 'Carte sur la page d’accueil', prevDetail: 'Page de l’expérience',
    fromLabel: 'À PARTIR DE', bookNow: 'Réserver', guestsWord: 'pers.',
    includedHint: 'Ce que le prix couvre — matériel, boissons, entrées…',
    highlightsHint: 'Vos arguments de vente — ce qui donne envie.',
    editTitle: 'Modifier l’expérience', newTitle: 'Nouvelle expérience',
    migrated: 'Migré depuis votre ancienne annonce — à compléter :',
    nr_cancel: 'politique d’annulation', nr_photos: 'photos', nr_coords: 'lien Google Maps',
    name: 'Nom de l’expérience *', namePh: 'ex. « Tour en jetski au coucher du soleil »',
    category: 'Catégorie *', city: 'Ville *', select: 'Sélectionner',
    subcategory: 'Sous-catégorie *', subHint: 'Classez chaque offre comme les clients la cherchent dans l’app : la table d’un beach club sous Restauration, son day pass sous Expériences, ses soirées sous Divertissement.',
    appFiles: 'Dans l’app, cette annonce apparaît sous', appSuggests: 'Suggestion d’après le titre',
    howPay: 'Comment les clients paient-ils ?', payApp: 'Paiement dans l’app', payFree: 'Réservation gratuite',
    payAppDesc: 'Le groupe paie à la réservation et partage le total dans l’app.',
    payFreeDesc: 'Réserver une table ou une entrée, sans paiement. Les extras restent possibles.',
    perPersonDesc: 'Le prix × le nombre de personnes.',
    perGroupDesc: 'Un seul prix, quelle que soit la taille du groupe.',
    anytimeDesc: 'Jours d’ouverture + horaires réservables.',
    setDaysDesc: 'Des jours et heures fixes chaque semaine.',
    oneOffDesc: 'Une date unique — un événement.',
    instantDesc: 'Le client est confirmé immédiatement.',
    approveDesc: 'Vous acceptez ou refusez chaque demande — sous 24 h. Rappel par e-mail après 12 h sans réponse.',
    cancelDesc: (h: number | undefined) => h != null ? (h >= 87600 ? 'Aucun remboursement, à aucun moment (billets de soirée).' : `Remboursement intégral jusqu’à ${h >= 48 ? `${h / 24} jours` : `${h} h`} avant · aucun remboursement ensuite.`) : '',
    changeLater: 'Modifiable à tout moment',
    price: 'Prix (XOF) *', priceIs: 'Ce prix s’applique', perGroup: 'Au groupe entier', perPerson: 'Par personne',
    minGroup: 'Groupe minimum', maxGroup: 'Groupe maximum', noLimit: 'Sans limite', unlimited: 'Illimité',
    netTitle: 'Ce que vous gagnez', netGuestPays: 'Le client paie', netCommission: 'Commission Palmera', netYouEarn: 'Vous recevez',
    netUnit: (u: string) => u === 'per_person' ? 'par personne' : 'par groupe',
    partyWord: (c: string) => ({ hotels: 'Occupation', villas: 'Voyageurs', dining: 'Taille de la table', nightlife: 'Taille du groupe', rentals: 'Passagers', yachts: 'Passagers', wellness: 'Participants', safari: 'Participants', islands: 'Passagers' } as Record<string, string>)[c] || 'Groupe',
    descGuide: 'Dites aux clients ce qu’ils vont vivre, ce qui rend l’expérience spéciale et ce qu’ils doivent savoir avant de réserver.',
    reorder: 'Glissez pour réordonner',
    partyHint: 'Palmera est fait pour réserver entre amis — c’est la taille de groupe que vous pouvez accueillir.',
    preview: 'Ce que les clients verront',
    previewLine: (n: number, total: string, each: string) => <>Un groupe de {n} amis paie <strong style={{ color: 'var(--db-text)' }}>{total} XOF</strong> — soit environ <strong style={{ color: 'var(--db-text)' }}>{each} XOF chacun</strong> une fois partagé dans l’app.</>,
    when: 'Quand peut-on réserver ?', anytime: 'Horaires réguliers', setDays: 'Jours & horaires fixes', oneOff: 'Événement unique',
    daysRun: 'Jours d’ouverture', startTimes: 'Heures de début', slotsPh: 'ex. « 9h, 14h, 17h »',
    hoursTitle: 'Horaires réservables', hoursFrom: 'Première réservation', hoursTo: 'Dernière réservation', lastHint: '« Dernière réservation » est la dernière heure qu’un client peut choisir, pas l’heure de fermeture.', midnightConfirm: 'Ces horaires commencent à 00:00 : les clients pourront réserver en pleine nuit. Est-ce bien voulu ?', hoursSame: 'Mêmes horaires tous les jours', hoursByDay: 'Horaires différents selon le jour', closed: 'Fermé',
    hoursHint: 'Le client choisit une heure de début dans ces horaires. La durée de ce qu’il réserve (2 h, 4 h, 60 min…) se définit comme un choix obligatoire à l’étape 6 — jamais ici.',
    stayTitle: 'Arrivée & départ', checkIn: 'Heure d’arrivée', checkOut: 'Heure de départ', minNights: 'Nuits minimum',
    stayHint: 'Le client choisit ses dates. Les types de chambre ou formules se définissent comme un choix obligatoire à l’étape 6.',
    eventEnd: 'Heure de fin',
    dayLabels: { Mon: 'Lun', Tue: 'Mar', Wed: 'Mer', Thu: 'Jeu', Fri: 'Ven', Sat: 'Sam', Sun: 'Dim' } as Record<string, string>,
    eventDate: 'Date de l’événement', startTime: 'Heure de début',
    where: 'Où est-ce ? (nom du lieu)', wherePh: 'ex. « Plage de Ngor »',
    makeMain: 'Photo principale',
    maps: 'Lien Google Maps', needPub: '*requis pour publier',
    mapOpen: 'Placer le lieu sur une carte', mapClose: 'Masquer la carte', mapOr: 'Pas de lien ? Cherchez le lieu ou placez un repère sur la carte.',
    mapsPh: 'Collez le lien Google Maps de votre lieu',
    mapsHint: 'Dans Google Maps : trouvez votre lieu → Partager → Copier le lien, puis collez-le ici. Les clients l’utilisent pour s’y rendre.',
    pinOk: ' ✓ Repère placé sur la carte de l’app.', pinPending: ' Ce lien ne contient pas de position : placez le repère sur la carte ci-dessous, sinon l’expérience n’apparaît pas sur la carte de l’app.',
    pinLooking: ' Recherche de la position…',
    doubleCharge: 'Attention : cette expérience a un prix par nombre de personnes ET un ensemble « Personnes en plus ». Une même personne serait facturée deux fois. Gardez l’un des deux.',
    soonOnly: 'Bientôt disponible : seule la photo principale est requise pour publier.',
    mainPhoto: 'Photo principale', photoHint: 'C’est la première photo que voient les clients — soignez-la.',
    menuLabel: 'Menu', menuHint: 'PDF ou image. Les clients l’ouvrent avec le bouton Menu de l’annonce, avant de réserver.',
    morePhotos: 'Autres photos',
    describe: 'Décrivez-la à un client', describePh: 'Que vont-ils faire ? Qu’est-ce qui la rend spéciale ?',
    included: 'Ce qui est inclus (un par ligne)', includedPh: 'Gilets de sauvetage\nBoissons',
    notIncluded: 'Non inclus (un par ligne)', notIncludedPh: 'Transport\nRepas',
    highlights: 'Points forts (un par ligne)', dress: 'Tenue exigée (si besoin)', dressPh: 'ex. « Chic décontracté »',
    langs: 'Langues parlées par votre équipe',
    langLabels: { French: 'Français', English: 'Anglais', Wolof: 'Wolof', Arabic: 'Arabe', Spanish: 'Espagnol' } as Record<string, string>,
    whenBooks: 'Quand un groupe réserve', instant: 'Confirmé instantanément', approve: 'J’approuve chaque réservation',
    cancelPolicy: 'Politique d’annulation', confirmTier: '— à confirmer',
    tierLabels: { flexible: '24 heures', moderate: '48 heures', strict: '3 jours', firm: '5 jours', week: '7 jours', two_weeks: '14 jours', month: '30 jours', non_refundable: 'Non remboursable' } as Record<string, string>,
    // Eric (Dec 4)
    fromOptions: 'Le prix vient uniquement des options (billets, tables, types de chambre)',
    fromOptionsHint: 'Laissez le prix de base à 0 : le client paie seulement ce qu’il choisit. Ajoutez les options à l’étape « Choix et extras ».',
    needPricedOption: 'Ajoutez au moins une option avec un prix (un billet, une table…).',
    zeroBookable: 'Un client peut réserver pour 0 F : rien ne l’oblige à prendre un billet ou une table. Passez ce choix en « un seul choix, obligatoire ».',
    otherLang: 'Description en anglais', translate: 'Traduire', translating: 'Traduction…',
    site: 'Lieu de l’établissement', siteNone: 'Autre adresse', privateEvent: 'Événement privé', privateHint: 'Seuls les invités la verront. Laissez-la non publiée jusqu’à la mise à jour de l’app qui la masque aux autres.', invited: 'Numéros invités, un par ligne', recurring: 'Réservation récurrente possible',
    stock: 'Stock', stockPh: 'Illimité', soldOutside: 'Vendus ailleurs', squarePreview: 'Dans l’app',
    menuName: 'Nom du menu', menuNamePh: 'ex. Carte, Boissons', addMenu: '+ Ajouter un menu', othersJoining: 'D’autres personnes peuvent se joindre', womenOnly: 'Réservé aux femmes', totalSpots: 'Places au total (par date)', spotsEvery: 'Notifier toutes les N places', spotsHint: 'Laissez vide pour ne pas afficher « Places restantes ». Les abonnés et ceux qui ont enregistré l’offre reçoivent une notification quand il en reste moins (par défaut toutes les 20, puis à 10).',
    listingState: 'Visibilité et accès',
    comingSoon: 'Bientôt disponible',
    comingSoonDesc: 'L’expérience est visible avec l’étiquette « Bientôt » mais la réservation est fermée.',
    priceOnRequest: 'Prix sur demande',
    priceOnRequestDesc: 'Pas de prix affiché. Le client envoie une demande ; vous lui répondez avec un prix.',
    ageLimit: 'Âge minimum',
    ageNone: 'Aucun', ageOther: 'Autre âge', ageYears: 'ans',
    optByGuests: '+ Prix selon le nombre de personnes', byPlanAdd: (set: string) => `+ Prix selon : ${set}`, byPlanTitle: 'Prix selon la formule choisie', byPlanHint: 'Ce que coûte cette personne en plus selon la formule réservée. Sans ligne pour une formule, le prix ci-dessus s’applique.', dayUseAdd: '+ Proposer la journée (day use)', dayUseTitle: 'Journée sans nuit (day use)', dayUseHint: 'Le client réserve la chambre pour la journée, sans nuit.', dayUseFrom: 'Arrivée dès', dayUseUntil: 'Départ avant', pastGuests: 'Inviter vos anciens clients', pastAll: 'Tous', pastNone: 'Aucun', pastCount: (n: number) => `${n} invité(s) parmi vos clients`, optByGuestsTitle: 'Prix selon le nombre de personnes',
    optByGuestsHint: 'Chaque groupe paie la ligne de sa taille ; un groupe plus grand que la dernière ligne paie la dernière ligne. L’application ne lit pas encore ce tableau : d’ici sa prochaine mise à jour, tout le monde paie la première ligne.',
    optOnePrice: 'Revenir à un seul prix', optFrom: (p: string) => `Dès ${p} XOF`, optPers: (_n: number) => 'pers.',
    ageHint: 'Badge « 18+ » sur l’expérience et confirmation de l’âge à la réservation.',
    occupancy: 'Prix de la chambre selon le nombre de personnes',
    occupancyHint: 'Optionnel. Prix par nuit pour 1, 2, 3… personnes (adultes et enfants). Une saison ajoute sa différence avec le prix de base.',
    occGuests: 'Personnes',
    occPrice: 'Prix par nuit',
    occAdd: '+ Ajouter un nombre de personnes',
    setType: 'Type de section',
    typeStandard: 'Standard', typeTickets: 'Billets', typeTables: 'Tables VIP', typeBottles: 'Bouteilles', typeExtraGuests: 'Personnes en plus',
    presetTickets: '+ Billets (early bird, standard)',
    presetTables: '+ Tables VIP',
    presetExtraGuests: '+ Personnes en plus par âge',
    perNight: 'Par nuit',
    peopleIncluded: 'Personnes incluses',
    peopleRange: 'Personnes', peopleFrom: 'de', peopleTo: 'à', minimumSpend: 'Minimum de consommation',
    optOnSale: 'En vente', optSoldOut: 'Complet', optHidden: 'Masqué', optState: 'Statut',
    availableUntil: 'Disponible jusqu’au',
    availableUntilHint: 'Vide = toujours. L’option disparaît de l’app à cette heure.',
    videoHint: 'Photos et vidéos (MP4 ou MOV, 100 Mo max). Les vidéos se lancent sans le son dans l’app.',
    seasons: 'Prix saisonniers', seasonsHint: 'Facultatif. Un prix différent pour certaines dates, chaque année (haute saison, fêtes). Pour un hébergement, chaque nuit est comptée au prix de sa saison. En dehors de ces dates, le prix de base s’applique.',
    seasonName: 'Nom (ex. Haute saison)', seasonFrom: 'Du', seasonTo: 'Au', seasonPrice: 'Prix (XOF)', seasonAdd: '+ Ajouter une saison', seasonRemove: 'Retirer',
    seasonBad: 'Indiquez les deux dates et un prix pour chaque saison, sinon elle ne sera pas enregistrée.',
    notesPh: 'Autre chose à savoir pour les clients (facultatif)',
    addons: 'Choix & extras',
    ao_q: 'Les clients doivent-ils choisir ou ajouter quelque chose en réservant ?',
    ao_optional: 'Facultatif — beaucoup d’expériences se réservent simplement au prix de base.',
    ao_card_choice_t: 'Choix obligatoire',
    ao_card_choice_d: 'Le client doit choisir une option pour réserver — type de chambre, durée, placement.',
    ao_card_extras_t: 'Options facultatives',
    ao_card_extras_d: 'Le client ajoute ce qu’il veut en plus — petit-déjeuner, transfert, GoPro.',
    ao_suggest: 'Ou partez d’un exemple :',
    ao_kind_choice_d: 'Le client doit choisir une option', ao_kind_extras_d: 'Le client ajoute les extras qu’il veut',
    ao_prev: 'Aperçu côté client',
    ao_prev_pickone: 'Choisissez-en une · obligatoire',
    ao_prev_optional: 'Facultatif — ajoutez ce que vous voulez',
    ao_prev_empty: 'Vos options apparaîtront ici au fur et à mesure.',
    ao_included: 'Inclus', ao_free: 'Gratuit',
    ao_optName: 'Nom de l’option', ao_optPrice: 'Prix en plus (XOF)',
    addChoiceSet: '+ Choix à faire', addExtrasSet: '+ Extras',
    kindChoice: 'Le client choisit UNE option', kindExtras: 'Extras — le client ajoute ce qu’il veut',
    setNameChoice: 'Titre du choix', setNameChoicePh: 'ex. « Type de chambre », « Placement »',
    setNameExtras: 'Titre', setNameExtrasPh: 'ex. « Extras », « À la carte »',
    remove: 'Retirer',
    optNamePhChoice: 'ex. « Vue mer »', optNamePhExtras: 'ex. « Formule boissons »',
    optPricePh: '+ Prix (XOF)',
    addOptChoice: '+ Ajouter une option', addOptExtras: '+ Ajouter un extra',
    suggTitle: 'Suggestions pour cette catégorie — touchez pour ajouter',
    optDescPh: 'Courte description (facultatif)', photo: 'Photo',
    toPublish: 'Pour publier, ajoutez :', blockPhoto: 'une photo', blockMaps: 'un lien Google Maps', blockCancel: 'la politique d’annulation',
    back: '← Retour', next: 'Suivant →', saveDraft: 'Enregistrer le brouillon',
    unpublish: 'Retirer de l’app', toContinue: 'Pour continuer, ajoutez :',
    fName: 'le nom', fCategory: 'la catégorie', fCity: 'la ville', fPrice: 'le prix',
    groupWarn: 'Le groupe maximum doit être supérieur ou égal au minimum.',
    addPhoto: '+ Photo', hidePhoto: 'Masquer les photos', optMax: 'Qté max par réservation', sortNote: 'Les options sont enregistrées de la moins chère à la plus chère : c’est l’ordre vu par les clients.',
    saving: 'Enregistrement…', keepLive: 'Enregistrer (reste en ligne)', publish: 'Publier',
  },
  en: {
    steps: [
      { title: 'What’s your experience called?', sub: 'Name, category and city' },
      { title: 'How do guests pay?', sub: 'Free or paid, and the price' },
      { title: 'How many people?', sub: 'Group size and minimum age' },
      { title: 'Where and when?', sub: 'Location and availability' },
      { title: 'Show it off', sub: 'Photos and description' },
      { title: 'Choices & extras', sub: 'What guests can add' },
      { title: 'Final details', sub: 'Confirmation and cancellation' },
      { title: 'Preview and French', sub: 'What guests will see' },
    ],
    summaryTitle: 'What do you want to edit?',
    stepOf: (a: number, b: number) => `Step ${a}/${b}`,
    previewNote: 'Approximate preview — the app may differ slightly.',
    prevHomeCard: 'Card on the home page', prevDetail: 'Experience page',
    fromLabel: 'FROM', bookNow: 'Book now', guestsWord: 'guests',
    includedHint: 'What the price covers — gear, drinks, entry…',
    highlightsHint: 'Your selling points — what makes people want it.',
    editTitle: 'Edit experience', newTitle: 'New experience',
    migrated: 'Migrated from your old listing — please finish:',
    nr_cancel: 'cancellation policy', nr_photos: 'photos', nr_coords: 'Google Maps link',
    name: 'Name of the experience *', namePh: 'e.g. "Sunset Jetski Tour"',
    category: 'Category *', city: 'City *', select: 'Select',
    subcategory: 'Subcategory *', subHint: 'File each offering the way guests look for it in the app: a beach club’s table under Dining, its day pass under Experiences, its parties under Entertainment.',
    appFiles: 'In the app this listing appears under', appSuggests: 'Suggested from the title',
    howPay: 'How do guests pay?', payApp: 'Pay in the app', payFree: 'Free to reserve',
    payAppDesc: 'The group pays at booking and splits the total in the app.',
    payFreeDesc: 'Reserve a table or a spot, no payment. Extras still possible.',
    perPersonDesc: 'The price × the number of people.',
    perGroupDesc: 'One price, whatever the group size.',
    anytimeDesc: 'Opening days + bookable hours.',
    setDaysDesc: 'Fixed days and times each week.',
    oneOffDesc: 'A single date — an event.',
    instantDesc: 'The guest is confirmed immediately.',
    approveDesc: 'You accept or decline each request — within 24h. Email reminder after 12h without a response.',
    cancelDesc: (h: number | undefined) => h != null ? (h >= 87600 ? 'No refund at any time (party tickets).' : `Full refund up to ${h >= 48 ? `${h / 24} days` : `${h}h`} before · no refund after that.`) : '',
    changeLater: 'You can change this later',
    price: 'Price (XOF) *', priceIs: 'This price is', perGroup: 'For the whole group', perPerson: 'Per person',
    minGroup: 'Smallest group', maxGroup: 'Largest group', noLimit: 'No limit', unlimited: 'Unlimited',
    netTitle: 'What you earn', netGuestPays: 'Guest pays', netCommission: 'Palmera commission', netYouEarn: 'You receive',
    netUnit: (u: string) => u === 'per_person' ? 'per person' : 'per group',
    partyWord: (c: string) => ({ hotels: 'Occupancy', villas: 'Guests', dining: 'Party size', nightlife: 'Party size', rentals: 'Passengers', yachts: 'Passengers', wellness: 'Participants', safari: 'Participants', islands: 'Passengers' } as Record<string, string>)[c] || 'Group',
    descGuide: 'Tell guests what they’ll experience, what makes it special, and anything they should know before booking.',
    reorder: 'Drag to reorder',
    partyHint: 'Palmera is built for friends booking together — this is the party size you can host.',
    preview: 'What guests will see',
    previewLine: (n: number, total: string, each: string) => <>A group of {n} friends pays <strong style={{ color: 'var(--db-text)' }}>{total} XOF</strong> — about <strong style={{ color: 'var(--db-text)' }}>{each} XOF each</strong> when they split it in the app.</>,
    when: 'When can guests book this?', anytime: 'Regular hours', setDays: 'Set days & times', oneOff: 'One-off event',
    daysRun: 'Days it runs', startTimes: 'Start times', slotsPh: 'e.g. "9am, 2pm, 5pm"',
    hoursTitle: 'Bookable hours', hoursFrom: 'First booking', hoursTo: 'Last booking', lastHint: '“Last booking” is the last time a guest can pick, not the time you close.', midnightConfirm: 'These hours start at 00:00, so guests could book in the middle of the night. Is that what you want?', hoursSame: 'Same hours every day', hoursByDay: 'Different hours per day', closed: 'Closed',
    hoursHint: 'Guests pick a start time within these hours. How long what they book lasts (2h, 4h, 60 min…) is a required choice in step 6 — never here.',
    stayTitle: 'Check-in & check-out', checkIn: 'Check-in time', checkOut: 'Check-out time', minNights: 'Minimum nights',
    stayHint: 'Guests pick their dates. Room types or packages are a required choice in step 6.',
    eventEnd: 'End time',
    dayLabels: { Mon: 'Mon', Tue: 'Tue', Wed: 'Wed', Thu: 'Thu', Fri: 'Fri', Sat: 'Sat', Sun: 'Sun' } as Record<string, string>,
    eventDate: 'Event date', startTime: 'Start time',
    where: 'Where is it? (name of the place)', wherePh: 'e.g. "Plage de Ngor"',
    makeMain: 'Make main',
    maps: 'Google Maps link', needPub: '*needed to publish',
    mapOpen: 'Place it on a map', mapClose: 'Hide the map', mapOr: 'No link? Search for the place or drop a pin on the map.',
    mapsPh: 'Paste the Google Maps link to your spot',
    mapsHint: 'In Google Maps: find your spot → Share → Copy link, and paste it here. Guests use it to navigate.',
    pinOk: ' ✓ Pin placed on the app’s map.', pinPending: ' This link has no position in it: place the pin on the map below, or the listing will not appear on the app’s map.',
    pinLooking: ' Looking up the position…',
    doubleCharge: 'Careful: this listing has a price by number of guests AND an “Extra guests” set. The same person would be charged twice. Keep one of the two.',
    soonOnly: 'Coming soon: only the main photo is needed to publish.',
    mainPhoto: 'Main photo', photoHint: 'This is the photo guests see first — make it count.',
    menuLabel: 'Menu', menuHint: 'PDF or image. Guests open it from the Menu button on the listing, before they book.',
    morePhotos: 'More photos',
    describe: 'Describe it to a guest', describePh: 'What will they do? What makes it special?',
    included: "What's included (one per line)", includedPh: 'Life jackets\nDrinks',
    notIncluded: 'Not included (one per line)', notIncludedPh: 'Transport\nMeals',
    highlights: 'Highlights (one per line)', dress: 'Dress code (if any)', dressPh: 'e.g. "Smart casual"',
    langs: 'Languages your team speaks',
    langLabels: { French: 'French', English: 'English', Wolof: 'Wolof', Arabic: 'Arabic', Spanish: 'Spanish' } as Record<string, string>,
    whenBooks: 'When a group books', instant: 'Confirmed instantly', approve: 'I approve each booking',
    cancelPolicy: 'Cancellation policy', confirmTier: '— please confirm',
    tierLabels: { flexible: '24 hours', moderate: '48 hours', strict: '3 days', firm: '5 days', week: '7 days', two_weeks: '14 days', month: '30 days', non_refundable: 'Non-refundable' } as Record<string, string>,
    // Eric (Dec 4)
    fromOptions: 'The price comes only from the options (tickets, tables, room types)',
    fromOptionsHint: 'Leave the base price at 0: guests pay only for what they pick. Add the options in the Choices and extras step.',
    needPricedOption: 'Add at least one option with a price (a ticket, a table…).',
    zeroBookable: 'A guest can book this for 0 F: nothing makes them take a ticket or a table. Make that set "choose one, required".',
    otherLang: 'Description in French', translate: 'Translate', translating: 'Translating…',
    site: 'Business location', siteNone: 'Another address', privateEvent: 'Private event', privateHint: 'Only invited people will see it. Keep it unpublished until the app update that hides it from everyone else.', invited: 'Invited phone numbers, one per line', recurring: 'Guests can book it as a repeating booking',
    stock: 'Stock', stockPh: 'No limit', soldOutside: 'Sold elsewhere', squarePreview: 'In the app',
    menuName: 'Menu name', menuNamePh: 'e.g. Food, Drinks', addMenu: '+ Add a menu', othersJoining: 'Others can join', womenOnly: 'Women only', totalSpots: 'Total spots (per date)', spotsEvery: 'Push every N spots', spotsHint: 'Leave empty to hide “Spots left”. Followers and people who saved it get a push as spots go (every 20 by default, then at 10).',
    listingState: 'Visibility and access',
    comingSoon: 'Coming soon',
    comingSoonDesc: 'The listing shows with a "Coming soon" label but booking is off.',
    priceOnRequest: 'Price on request',
    priceOnRequestDesc: 'No price shown. The guest sends a request and you reply with a price.',
    ageLimit: 'Minimum age',
    ageNone: 'None', ageOther: 'Other age', ageYears: 'years',
    optByGuests: '+ Price by number of guests', byPlanAdd: (set: string) => `+ Price by: ${set}`, byPlanTitle: 'Price by the plan picked', byPlanHint: 'What this extra person costs with each plan. With no row for a plan, the price above applies.', dayUseAdd: '+ Offer day use', dayUseTitle: 'Day use (no night)', dayUseHint: 'Guests book the room for the day, without a night.', dayUseFrom: 'Arrive from', dayUseUntil: 'Leave by', pastGuests: 'Invite your past guests', pastAll: 'All', pastNone: 'None', pastCount: (n: number) => `${n} invited from your guests`, optByGuestsTitle: 'Price by number of guests',
    optByGuestsHint: 'Each party pays the row for its size; a party larger than the last row pays the last row. The app does not read this table yet: until its next update, everyone pays the first row.',
    optOnePrice: 'Back to one price', optFrom: (p: string) => `From ${p} XOF`, optPers: (n: number) => (n === 1 ? 'guest' : 'guests'),
    ageHint: 'An "18+" badge on the listing and an age confirmation at booking.',
    occupancy: 'Room price by number of guests',
    occupancyHint: 'Optional. Price per night for 1, 2, 3… people (adults and children). A season adds its difference from the base price.',
    occGuests: 'Guests',
    occPrice: 'Price per night',
    occAdd: '+ Add a party size',
    setType: 'Section type',
    typeStandard: 'Standard', typeTickets: 'Tickets', typeTables: 'VIP tables', typeBottles: 'Bottles', typeExtraGuests: 'Extra guests',
    presetTickets: '+ Ticket tiers (early bird, standard)',
    presetTables: '+ VIP tables',
    presetExtraGuests: '+ Extra guests by age',
    perNight: 'Per night',
    peopleIncluded: 'People included',
    peopleRange: 'People', peopleFrom: 'from', peopleTo: 'to', minimumSpend: 'Minimum spend',
    optOnSale: 'On sale', optSoldOut: 'Sold out', optHidden: 'Hidden', optState: 'Status',
    availableUntil: 'Available until',
    availableUntilHint: 'Empty = always. The option disappears from the app at this time.',
    videoHint: 'Photos and videos (MP4 or MOV, 100 MB max). Videos play muted in the app.',
    seasons: 'Seasonal prices', seasonsHint: 'Optional. A different price for certain dates, every year (high season, holidays). For a stay, each night is charged at its season’s price. Outside these dates the base price applies.',
    seasonName: 'Name (e.g. High season)', seasonFrom: 'From', seasonTo: 'To', seasonPrice: 'Price (XOF)', seasonAdd: '+ Add a season', seasonRemove: 'Remove',
    seasonBad: 'Give each season both dates and a price, or it will not be saved.',
    notesPh: 'Anything else guests should know (optional)',
    addons: 'Choices & extras',
    ao_q: 'Do guests need to choose or add anything when they book?',
    ao_optional: 'Optional — many experiences are simply booked at the base price.',
    ao_card_choice_t: 'Required choice',
    ao_card_choice_d: 'The guest must pick one option to book — room type, duration, seating.',
    ao_card_extras_t: 'Optional add-ons',
    ao_card_extras_d: 'The guest adds whatever they like on top — breakfast, transfer, GoPro.',
    ao_suggest: 'Or start from an example:',
    ao_kind_choice_d: 'Guest must select one option', ao_kind_extras_d: 'Guest can add any extras they want',
    ao_prev: 'Guest preview',
    ao_prev_pickone: 'Pick one · required',
    ao_prev_optional: 'Optional — add what you like',
    ao_prev_empty: 'Your options will appear here as you type.',
    ao_included: 'Included', ao_free: 'Free',
    ao_optName: 'Option name', ao_optPrice: 'Extra price (XOF)',
    addChoiceSet: '+ A choice to make', addExtrasSet: '+ Extras',
    kindChoice: 'Guest picks ONE option', kindExtras: 'Extras — guest adds what they want',
    setNameChoice: 'What is being chosen?', setNameChoicePh: 'e.g. "Room type", "Seating"',
    setNameExtras: 'Title', setNameExtrasPh: 'e.g. "Extras", "Add-ons"',
    remove: 'Remove',
    optNamePhChoice: 'e.g. "Sea view"', optNamePhExtras: 'e.g. "Drinks package"',
    optPricePh: '+ Price (XOF)',
    addOptChoice: '+ Add an option', addOptExtras: '+ Add an extra',
    suggTitle: 'Suggestions for this category — tap to add',
    optDescPh: 'Short description (optional)', photo: 'Photo',
    toPublish: 'To publish, add:', blockPhoto: 'a photo', blockMaps: 'a Google Maps link', blockCancel: 'cancellation policy',
    back: '← Back', next: 'Next →', saveDraft: 'Save as draft',
    unpublish: 'Unpublish', toContinue: 'To continue, add:',
    fName: 'a name', fCategory: 'a category', fCity: 'a city', fPrice: 'a price',
    groupWarn: 'Largest group must be at least the smallest group.',
    addPhoto: '+ Photo', hidePhoto: 'Hide photos', optMax: 'Max per booking', sortNote: 'Options are saved cheapest first, which is the order guests see.',
    saving: 'Saving…', keepLive: 'Save & keep live', publish: 'Publish',
  },
}


const inputStyle: React.CSSProperties = { width: '100%', background: 'var(--db-bg-input)', border: '1px solid var(--db-border-subtle)', borderRadius: '0.25rem', padding: '0.625rem 0.75rem', color: 'var(--db-text)', fontSize: '0.875rem', fontFamily: 'var(--font-sans)', boxSizing: 'border-box' }
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '0.6875rem', color: 'var(--db-text-faint)', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.375rem', fontFamily: 'var(--font-sans)' }
const hintStyle: React.CSSProperties = { fontSize: '0.6875rem', color: 'var(--db-text-ghost)', fontFamily: 'var(--font-sans)', margin: '0.25rem 0 0', lineHeight: 1.5 }
const rowStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))', gap: '1rem', marginBottom: '1rem' }

export interface ExperienceFormData extends Partial<Experience> {
  optionGroupsDraft?: (OptionGroup & { options: (Option & { _isNew?: boolean })[] })[]
}

interface ExperienceModalProps {
  /** Owner of the listing — the PARTNER's uid, even when an admin authors it. */
  providerId: string
  /** Whose Storage folder uploads land in. Defaults to providerId; the admin
   *  passes their own uid because partner paths aren't theirs to write. */
  storageUid?: string
  companyId: string
  /** Company display name — shown on the guest-card preview. */
  companyName?: string
  /** Company's commission rate (0.118 = 11.8%) — powers the "you earn" line in pricing. */
  commissionRate?: number | null
  defaultCategory?: string
  /** The app main categories the business ticked on its profile — those
   *  tiles are outlined, and a one-category business starts a new listing
   *  there. Never restricts the choice. */
  companyCategories?: MainCategoryId[]
  defaultCity?: string
  experience?: Experience
  existingOptions?: Option[]
  onSave: (data: Partial<Experience>, optionGroups: (OptionGroup & { options: (Option & { _isNew?: boolean })[] })[]) => Promise<void>
  onClose: () => void
}

// Two kinds, matching how partners actually think:
//  'choice' — the guest must pick exactly one (room type, seating).
//  'extras' — optional add-ons, any number, with quantities (drinks, transfer).
// Stored as the same OptionGroup shape; kind is derived from `required`.
type SetKind = 'choice' | 'extras'
const KIND_FLAGS: Record<SetKind, Pick<OptionGroup, 'required' | 'minSelect' | 'maxSelect' | 'allowQuantity'>> = {
  choice: { required: true, minSelect: 1, maxSelect: 1, allowQuantity: false },
  extras: { required: false, minSelect: 0, maxSelect: 99, allowQuantity: true },
}
const kindOf = (g: OptionGroup): SetKind => (g.required ? 'choice' : 'extras')
const emptyGroup = (kind: SetKind): OptionGroup & { options: (Option & { _isNew?: boolean })[] } => ({
  id: `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: '', ...KIND_FLAGS[kind], sortOrder: 0, options: [],
})
const emptyOption = (groupId: string): Option & { _isNew?: boolean } => ({
  groupId, name: '', description: '', img: null, gallery: [], price: 0, maxQuantityPerBooking: 1, active: true, sortOrder: 0, _isNew: true,
})

const fmt = formatAmount

// Jordan/ChatGPT #23: extras are Palmera's upsell engine — seed each category
// with the add-ons a business would otherwise forget to list.
const EXTRAS_SUGGESTIONS: Record<string, { fr: string; en: string }[]> = {
  hotels: [{ fr: 'Petit-déjeuner', en: 'Breakfast' }, { fr: 'Transfert aéroport', en: 'Airport transfer' }, { fr: 'Départ tardif', en: 'Late checkout' }, { fr: 'Dîner', en: 'Dinner' }, { fr: 'Spa', en: 'Spa' }],
  villas: [{ fr: 'Chef privé', en: 'Private chef' }, { fr: 'Ménage quotidien', en: 'Daily housekeeping' }, { fr: 'Transfert aéroport', en: 'Airport transfer' }, { fr: 'Petit-déjeuner', en: 'Breakfast' }],
  yachts: [{ fr: 'Traiteur', en: 'Catering' }, { fr: 'Champagne', en: 'Champagne' }, { fr: 'Photographe', en: 'Photographer' }, { fr: 'DJ', en: 'DJ' }],
  islands: [{ fr: 'Déjeuner', en: 'Lunch' }, { fr: 'Équipement snorkeling', en: 'Snorkeling gear' }, { fr: 'Photographe', en: 'Photographer' }],
  safari: [{ fr: 'Transport', en: 'Transportation' }, { fr: 'Repas', en: 'Meal' }, { fr: 'Guide privé', en: 'Private guide' }],
  rentals: [{ fr: 'Chauffeur', en: 'Driver' }, { fr: 'Siège enfant', en: 'Child seat' }, { fr: 'Livraison à l’aéroport', en: 'Airport delivery' }, { fr: 'Plein d’essence', en: 'Full tank' }],
  dining: [{ fr: 'Accord mets-vins', en: 'Wine pairing' }, { fr: 'Gâteau d’anniversaire', en: 'Birthday cake' }, { fr: 'Salle privée', en: 'Private room' }, { fr: 'Bouteille de champagne', en: 'Bottle of champagne' }],
  nightlife: [{ fr: 'Service bouteille', en: 'Bottle service' }, { fr: 'Table VIP', en: 'VIP table' }, { fr: 'Coupe-file', en: 'Skip the line' }],
  wellness: [{ fr: 'Séance prolongée', en: 'Extended session' }, { fr: 'Formule duo', en: 'Couples package' }, { fr: 'Thé & collation', en: 'Tea & snack' }],
  activities: [{ fr: 'Photos souvenir', en: 'Souvenir photos' }, { fr: 'Équipement', en: 'Equipment' }, { fr: 'Transport', en: 'Transportation' }, { fr: 'Collation', en: 'Snack' }],
  entertainment: [{ fr: 'Place VIP', en: 'VIP seat' }, { fr: 'Rencontre avec les artistes', en: 'Meet & greet' }, { fr: 'Boisson offerte', en: 'Welcome drink' }],
  sports: [{ fr: 'Équipement', en: 'Equipment' }, { fr: 'Coach privé', en: 'Private coach' }, { fr: 'Boissons', en: 'Drinks' }],
  lifestyle: [{ fr: 'Photographe', en: 'Photographer' }, { fr: 'Transport', en: 'Transportation' }, { fr: 'Champagne', en: 'Champagne' }],
}

// One-tap starter examples for the Choices & extras step, keyed by category id
// (config/categories). Tapping a chip creates a correctly-kinded, pre-named set
// so partners start from a familiar example instead of a blank form. The
// parenthetical part is chip-display only — it's stripped from the set name.
const SUGGEST: Record<string, { kind: SetKind; fr: string; en: string }[]> = {
  hotels: [
    { kind: 'choice', fr: 'Type de chambre', en: 'Room type' },
    { kind: 'extras', fr: 'Extras (petit-déjeuner, spa…)', en: 'Extras (breakfast, spa…)' },
  ],
  rentals: [
    { kind: 'choice', fr: 'Durée', en: 'Duration' },
    { kind: 'choice', fr: 'Couleur', en: 'Color' },
    { kind: 'extras', fr: 'Extras (GoPro, gilet…)', en: 'Extras (GoPro, vest…)' },
  ],
  dining: [
    { kind: 'choice', fr: 'Placement', en: 'Seating' },
    { kind: 'extras', fr: 'Extras (formule boissons…)', en: 'Extras (drinks package…)' },
  ],
  wellness: [
    { kind: 'choice', fr: 'Type de soin', en: 'Treatment type' },
    { kind: 'extras', fr: 'Extras', en: 'Extras' },
  ],
  nightlife: [
    { kind: 'choice', fr: 'Type de table', en: 'Table type' },
    { kind: 'extras', fr: 'Extras (bouteilles…)', en: 'Extras (bottles…)' },
  ],
  safari: [
    { kind: 'choice', fr: 'Durée', en: 'Duration' },
    { kind: 'extras', fr: 'Extras', en: 'Extras' },
  ],
}
const SUGGEST_DEFAULT: { kind: SetKind; fr: string; en: string }[] = [
  { kind: 'choice', fr: 'Un choix (ex. durée)', en: 'A choice (e.g. duration)' },
  { kind: 'extras', fr: 'Extras', en: 'Extras' },
]

/** Airbnb-style choice cards: big tap targets that EXPLAIN each option in a
 * sentence, replacing skinny segmented pills that only named them. */
function ChoiceCards<T extends string>({ value, onChange, options, columns }: {
  value: T | undefined
  onChange: (v: T) => void
  options: { v: T; icon: string; label: string; desc?: string }[]
  /** Fixed column count (e.g. 2 → a 2×2 square for four options). Default: auto-fit. */
  columns?: number
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: columns ? `repeat(${columns}, minmax(0, 1fr))` : 'repeat(auto-fit, minmax(min(100%, 11rem), 1fr))', gap: '0.625rem' }}>
      {options.map((o) => {
        const active = value === o.v
        return (
          <button key={o.v} onClick={() => onChange(o.v)}
            className={active ? 'pf-glass pf-glass-gold' : 'pf-glass'}
            style={{ textAlign: 'left', padding: '0.875rem 1rem', borderRadius: '0.5rem', cursor: 'pointer' }}>
            <div style={{ fontSize: '1rem', marginBottom: '0.375rem', color: active ? 'var(--db-gold)' : 'var(--db-text-faint)' }}>{o.icon}</div>
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: active ? 'var(--db-gold)' : 'var(--db-text)', marginBottom: o.desc ? '0.25rem' : 0 }}>{o.label}</div>
            {o.desc && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '0.6875rem', color: 'var(--db-text-ghost)', lineHeight: 1.45 }}>{o.desc}</div>}
          </button>
        )
      })}
    </div>
  )
}

/** − n + stepper — counts are tapped, never typed (mobile-first). */
function Stepper({ value, min = 1, onChange, noLimit, noLimitLabel, unlimitedLabel }: {
  value: number; min?: number; onChange: (v: number) => void
  /** Show a "no limit" toggle (max-group only). NO_LIMIT is stored as 0. */
  noLimit?: boolean; noLimitLabel?: string; unlimitedLabel?: string
}) {
  const btn: React.CSSProperties = { width: '2.25rem', height: '2.25rem', borderRadius: '50%', border: '1px solid var(--db-border-gold)', background: 'transparent', color: 'var(--db-text)', fontSize: '1.125rem', cursor: 'pointer', lineHeight: 1 }
  const unlimited = noLimit && value === 0
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
        <button onClick={() => onChange(Math.max(min, (unlimited ? min : value) - 1))} disabled={unlimited || value <= min}
          style={{ ...btn, opacity: unlimited || value <= min ? 0.35 : 1, cursor: unlimited || value <= min ? 'default' : 'pointer' }}>−</button>
        {unlimited ? (
          <span style={{ fontFamily: 'var(--font-display)', color: 'var(--db-gold)', fontSize: '1.05rem', minWidth: '4.5rem', textAlign: 'center' }}>∞ {unlimitedLabel}</span>
        ) : (
          // Jordan: type the number directly instead of tapping + eleven times.
          <input type="number" min={min} value={value}
            onChange={(e) => { const n = parseInt(e.target.value, 10); onChange(isNaN(n) ? min : Math.max(min, n)) }}
            style={{ width: '4.5rem', textAlign: 'center', background: 'var(--db-bg-input)', border: '1px solid var(--db-border-subtle)', borderRadius: '0.375rem', padding: '0.4375rem 0.25rem', color: 'var(--db-text)', fontFamily: 'var(--font-display)', fontSize: '1.125rem' }} />
        )}
        <button onClick={() => onChange((unlimited ? min : value) + 1)} disabled={unlimited}
          style={{ ...btn, opacity: unlimited ? 0.35 : 1, cursor: unlimited ? 'default' : 'pointer' }}>+</button>
      </div>
      {noLimit && (
        <button onClick={() => onChange(unlimited ? Math.max(min, 10) : 0)}
          style={{ marginTop: '0.5rem', background: 'transparent', border: 'none', color: unlimited ? 'var(--db-gold)' : 'var(--db-text-faint)', fontSize: '0.6875rem', fontFamily: 'var(--font-sans)', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>
          {noLimitLabel}
        </button>
      )}
    </div>
  )
}


export default function ExperienceModal({ providerId, storageUid, companyId, companyName, commissionRate, defaultCategory, companyCategories, defaultCity, experience, existingOptions, onSave, onClose }: ExperienceModalProps) {
  const uploadUid = storageUid || providerId
  // An admin authoring for a partner uploads into their own folder.
  const isAdmin = !!storageUid && storageUid !== providerId
  const locale = useLocale()
  useEscape(onClose)
  const T = M[locale]
  const [categories, setCategories] = useState<Opt[]>([])
  const [cities, setCities] = useState<Opt[]>([])
  const [tierHours, setTierHours] = useState<Partial<Record<CancellationTier, number>>>({})
  const [saving, setSaving] = useState(false)
  const [showMap, setShowMap] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [step, setStep] = useState(0)
  // Airbnb pattern: the wizard walks NEW listings question by question; EDITS
  // open on a section summary that jumps straight to the right screen.
  const [view, setView] = useState<'summary' | 'steps'>(experience ? 'summary' : 'steps')
  const [photoOpen, setPhotoOpen] = useState<Record<string, boolean>>({})
  // The business's places, when it has more than one (Yuma: Dakar, Saly).
  const [sites, setSites] = useState<CompanyLocation[]>([])
  // The business's other live listings: a booking on one can unlock an add-on price.
  const [siblings, setSiblings] = useState<{ id: string; title: string }[]>([])
  useEffect(() => { let dead = false; getPublishedExperiencesByCompany(companyId).then((x) => { if (!dead) setSiblings(x.filter((e) => e.id && e.id !== experience?.id).map((e) => ({ id: e.id!, title: e.title }))) }).catch(() => {}); return () => { dead = true } }, [companyId, experience?.id])
  useEffect(() => { let dead = false; getCompany(companyId).then((c) => { if (!dead) setSites((c?.locations ?? []).filter((l) => l.name)) }).catch(() => {}); return () => { dead = true } }, [companyId])
  const otherLang: 'en' | 'fr' = locale === 'fr' ? 'en' : 'fr'
  const [trBusy, setTrBusy] = useState(false)
  const [trError, setTrError] = useState('')
  const translate = async () => {
    setTrBusy(true); setTrError('')
    try { const r = await adminApi<{ text: string }>('POST', '/api/translate', { text: form.description, to: otherLang }); setForm((p) => ({ ...p, descriptionI18n: { ...(p.descriptionI18n || {}), [otherLang]: r.text } })) }
    catch (e) { setTrError((e as Error).message) }
    setTrBusy(false)
  }
  const [invitedText, setInvitedText] = useState(() => (experience?.invitedPhones ?? []).join('\n'))
  // Private event: people picked from the business's past guests (Jordan, Dec 16 #11).
  const [invitedUids, setInvitedUids] = useState<string[]>(() => experience?.invitedUids ?? [])
  const [pastGuests, setPastGuests] = useState<{ uid: string; name: string }[] | null>(null)
  const [menuRows, setMenuRows] = useState<{ key: string; label: string; url: string; type: 'pdf' | 'image' }[]>(() => {
    const saved = (experience?.menus ?? []).filter((m) => m?.url)
    const rows = saved.length ? saved : experience?.menuUrl ? [{ label: '', url: experience.menuUrl, type: experience.menuType || 'image' as const }] : []
    return rows.map((m, i) => ({ key: `m${i}`, label: m.label || '', url: m.url, type: m.type === 'pdf' ? 'pdf' as const : 'image' as const }))
  })

  const [form, setForm] = useState<Partial<Experience>>(() => ({
    mode: 'paid', priceUnit: 'flat', currency: 'XOF', confirmationType: 'provider_confirmed',
    cancellationPolicy: { tier: 'moderate', customNotes: null, policyVersion: 'v1' },
    scheduleType: 'ongoing', schedule: null, optionGroups: [],
    title: '', location: '', category: defaultCategory || '', city: defaultCity || '',
    mapsLink: null, lat: null, lng: null, duration: '', minGuests: 1, maxGuests: 10,
    menuUrl: null, menuType: null,
    img: '', gallery: [], description: '', includes: [], highlights: [],
    languages: [], excludes: [], dressCode: null,
    ...experience,
    // App taxonomy: an existing listing without the pair opens pre-filled with
    // exactly what the app computes for it today, so saving changes nothing a
    // member sees unless the partner picks something else.
    ...(() => {
      const main = experience?.mainCategory, sub = experience?.subcategory
      if (isMainCategoryId(main) && (sub == null || isSubcategoryId(sub))) return { mainCategory: main, subcategory: sub ?? null }
      if (!experience && companyCategories?.length === 1) return { mainCategory: companyCategories[0], subcategory: null }
      if (!experience && !defaultCategory) return { mainCategory: null, subcategory: null }
      const c = classifyListing({ category: experience?.category || defaultCategory, mainCategory: main, subcategory: sub, title: experience?.title, tag: experience?.tag })
      return { mainCategory: c.main, subcategory: c.sub }
    })(),
  }))
  const isPrivate = !!form.private
  useEffect(() => {
    if ((!isPrivate && !form.visibleTo) || pastGuests || !companyId) return
    adminApi<{ guests: { uid: string; name: string }[] }>('GET', `/api/partner/guests?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => setPastGuests(r.guests)).catch(() => setPastGuests([]))
  }, [isPrivate, form.visibleTo, pastGuests, companyId])
  const [groups, setGroups] = useState<(OptionGroup & { options: (Option & { _isNew?: boolean })[] })[]>(() => {
    if (!experience?.optionGroups?.length) return []
    // Options open in their saved order (cheapest first), not document-id order.
    return experience.optionGroups.map((g) => ({ ...g, options: (existingOptions || []).filter((o) => o.groupId === g.id).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)) }))
  })

  const [eventDateStr, setEventDateStr] = useState(() => toDateTimeInputs(experience?.eventDate).date)
  const [eventTimeStr, setEventTimeStr] = useState(() => toDateTimeInputs(experience?.eventDate).time || '19:00')
  const [eventEndStr, setEventEndStr] = useState(() => toDateTimeInputs(experience?.eventEnd).time || '23:00')
  const [hoursByDay, setHoursByDay] = useState<boolean>(() => !!experience?.schedule?.hours?.byDay && Object.keys(experience.schedule.hours.byDay).length > 0)

  useEffect(() => {
    getEnabledCategories().then(setCategories)
    getEnabledCities().then(setCities)
    getPolicies().then((p) => {
      if (!p) return
      setTierHours(Object.fromEntries(CANCELLATION_TIERS.map((t) => [t, p.tiers[t]?.cancelDeadlineHours ?? DEFAULT_TIER_HOURS[t]])))
    })
  }, [])

  const set = <K extends keyof Experience>(field: K, value: Experience[K]) => setForm((p) => ({ ...p, [field]: value }))
  // Category pair → also rewrite the legacy `category` the pair maps to, so
  // Android (which still places by `category`) and the app's fallback agree
  // with what the partner chose. Changing the main clears a sub that doesn't
  // belong to it and pre-selects the app's own suggestion from the title.
  const setMainCategory = (main: MainCategoryId) => setForm((p) => {
    const keep = p.subcategory && subcategoriesFor(main).some((s) => s.id === p.subcategory) ? p.subcategory : null
    const sub = keep ?? classifyListing({ mainCategory: main, title: p.title, tag: p.tag }).sub
    return { ...p, mainCategory: main, subcategory: sub, category: legacyCategoryFor(main, sub) }
  })
  const setSubcategory = (sub: string) => setForm((p) => ({ ...p, subcategory: sub || null, category: legacyCategoryFor(p.mainCategory, sub || null) }))
  const setCancelTier = (tier: CancellationTier) => setForm((p) => ({ ...p, cancellationPolicy: { tier, customNotes: p.cancellationPolicy?.customNotes ?? null, policyVersion: p.cancellationPolicy?.policyVersion || 'v1' } }))
  const setSchedule = (patch: Partial<NonNullable<Experience['schedule']>>) => setForm((p) => ({ ...p, schedule: { ...(p.schedule || {}), ...patch } }))
  const toggleLanguage = (lang: string) => setForm((p) => {
    const langs = p.languages || []
    return { ...p, languages: langs.includes(lang) ? langs.filter((l) => l !== lang) : [...langs, lang] }
  })
  const toggleDay = (day: string) => {
    const days = form.schedule?.days || []
    setSchedule({ days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] })
  }
  const linesToArray = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)
  // RAW text for the multi-line list fields. Binding these straight to
  // array.join('\n') made Enter and trailing spaces impossible to type —
  // the parse ran on every keystroke and ate them. Type freely here; the
  // form arrays stay in sync for saving.
  const [listText, setListText] = useState({
    includes: (experience?.includes || []).join('\n'),
    excludes: (experience?.excludes || []).join('\n'),
    highlights: (experience?.highlights || []).join('\n'),
  })
  const setList = (field: 'includes' | 'excludes' | 'highlights', raw: string) => {
    setListText((p) => ({ ...p, [field]: raw }))
    set(field, linesToArray(raw) as Experience[typeof field])
  }

  const isPaid = form.mode === 'paid'
  const isOneTime = form.scheduleType === 'one_time'
  // Eric (Dec 4) P1-6: a paid listing priced only by its options (tickets,
  // tables, room types): base price 0, the guest pays what they pick.
  const [priceFromOptions, setPriceFromOptions] = useState<boolean>(() => experience?.mode === 'paid' && !experience?.price)
  const pricedOption = groups.some((g) => g.options.some((o) => optionHasPrice(o)))
  // Paid, priced by its options, yet no required set where every choice on
  // sale has a price: the guest can check out with nothing (Jordan, Dec 10).
  const zeroBookable = isPaid && priceFromOptions && pricedOption && !form.comingSoon
    && !groups.some((g) => g.required && g.options.filter((o) => o.active !== false).length > 0 && g.options.filter((o) => o.active !== false).every((o) => optionHasPrice(o)))
  const stayListing = form.mainCategory ? form.mainCategory === 'stay' : (form.category === 'hotels' || form.category === 'villas')
  // A short Maps link (maps.app.goo.gl) hides its coordinates behind a
  // redirect. The apps place the pin from lat/lng only, so look them up.
  const [pinLooking, setPinLooking] = useState(false)
  useEffect(() => {
    const link = form.mapsLink
    if (!link || form.lat != null || parseMapsLink(link) || !/^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//i.test(link)) return
    let dead = false
    setPinLooking(true)
    const t = setTimeout(async () => {
      try {
        const token = await auth.currentUser?.getIdToken()
        const r = await fetch('/api/maps/resolve', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token ?? ''}` }, body: JSON.stringify({ url: link }) })
        const d = await r.json().catch(() => null) as { pin?: { lat: number; lng: number } | null } | null
        if (!dead && d?.pin) setForm((p) => (p.mapsLink === link && p.lat == null ? { ...p, lat: d.pin!.lat, lng: d.pin!.lng } : p))
      } catch { /* the pin can still be placed by hand */ }
      if (!dead) setPinLooking(false)
    }, 500)
    return () => { dead = true; clearTimeout(t); setPinLooking(false) }
  }, [form.mapsLink, form.lat])
  const canSave = !!form.title && !!form.category && !!form.mainCategory && !!form.city
    && (!isPaid || !!form.price || (priceFromOptions && pricedOption) || !!form.comingSoon)

  // Order matters — it's the order guests see in the app. Drag a set by its
  // handle instead of deleting and rebuilding it.
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const moveGroup = (from: number, to: number) => setGroups((g) => {
    if (to < 0 || to >= g.length || from === to) return g
    const next = [...g]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    return next.map((x, i) => ({ ...x, sortOrder: i }))
  })
  const addGroupNamed = (kind: SetKind, name: string) => setGroups((g) => {
    const ng = emptyGroup(kind)
    ng.name = name
    ng.options = [emptyOption(ng.id), emptyOption(ng.id)]
    return [...g, ng]
  })
  const setKind = (id: string, kind: SetKind) => updateGroup(id, { ...KIND_FLAGS[kind], ...(kind === 'choice' ? { kind: null } : {}) })
  // Eric (Dec 4): ready-made sections for party brands and hotels.
  const addPreset = (kind: OptionGroupKind) => setGroups((g) => {
    const fr = locale === 'fr'
    const ng = { ...emptyGroup('extras'), kind }
    const opt = (name: string, extra: Partial<Option> = {}) => ({ ...emptyOption(ng.id), name, ...extra })
    if (kind === 'tickets') {
      ng.name = fr ? 'Billets' : 'Tickets'
      ng.options = [opt('Early bird', { maxQuantityPerBooking: 10 }), opt('Standard', { maxQuantityPerBooking: 10 })]
    } else if (kind === 'tables') {
      ng.name = fr ? 'Tables VIP' : 'VIP tables'
      ng.options = [opt(fr ? 'Table 4 personnes' : 'Table for 4', { peopleIncluded: 4 }),
                    opt(fr ? 'Table ladies 5 personnes' : 'Ladies table for 5', { peopleIncluded: 5 })]
    } else if (kind === 'extra_guests') {
      ng.name = fr ? 'Personnes en plus' : 'Extra guests'
      ng.options = [opt(fr ? '13 ans et plus' : 'Ages 13 and over', { perNight: true, maxQuantityPerBooking: 6 }),
                    opt(fr ? '4 à 12 ans' : 'Ages 4 to 12', { perNight: true, maxQuantityPerBooking: 6 }),
                    opt(fr ? 'Moins de 4 ans' : 'Under 4', { perNight: true, maxQuantityPerBooking: 6 })]
    } else {
      ng.name = fr ? 'Bouteilles' : 'Bottles'
      ng.options = [opt(''), opt('')]
    }
    return [...g, ng]
  })
  const removeGroup = (id: string) => setGroups((g) => g.filter((x) => x.id !== id))
  const updateGroup = (id: string, patch: Partial<OptionGroup>) => setGroups((g) => g.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const addOption = (groupId: string) => setGroups((g) => g.map((x) => (x.id === groupId ? { ...x, options: [...x.options, emptyOption(groupId)] } : x)))
  const addNamedOption = (groupId: string, name: string) => setGroups((g) => g.map((x) => (x.id === groupId ? { ...x, options: [...x.options, { ...emptyOption(groupId), name }] } : x)))
  const removeOption = (groupId: string, idx: number) => setGroups((g) => g.map((x) => (x.id === groupId ? { ...x, options: x.options.filter((_, i) => i !== idx) } : x)))
  const moveOption = (groupId: string, from: number, to: number) => setGroups((g) => g.map((x) => {
    if (x.id !== groupId || to < 0 || to >= x.options.length) return x
    const opts = [...x.options]
    const [moved] = opts.splice(from, 1)
    opts.splice(to, 0, moved)
    return { ...x, options: opts }
  }))
  const updateOptionAt = (groupId: string, idx: number, patch: Partial<Option>) =>
    setGroups((g) => g.map((x) => (x.id === groupId ? { ...x, options: x.options.map((o, i) => (i === idx ? { ...o, ...patch } : o)) } : x)))

  // A coming-soon listing shows a label with booking off, so it can go out
  // before its place, date or price are settled (Eric, Dec 4, item 5).
  const publishBlockers = (form.comingSoon ? [!form.img && T.blockPhoto] : [
    !form.img && T.blockPhoto,
    !form.mapsLink && T.blockMaps,
    !form.cancellationPolicy?.tier && T.blockCancel,
  ]).filter(Boolean) as string[]
  const canPublish = canSave && publishBlockers.length === 0

  const handleSave = async (mode: 'draft' | 'publish' | 'unpublish') => {
    if (!canSave || (mode === 'publish' && !canPublish)) return
    setSaving(true); setSaveError('')
    try {
    const optionGroups: OptionGroup[] = groups.map(({ options: _opts, ...g }) => ({ ...g, kind: g.kind ?? null }))
    const eventDate = isOneTime && eventDateStr
      ? (new Date(`${eventDateStr}T${eventTimeStr || '00:00'}`) as unknown as Experience['eventDate'])
      : null
    // Eric (Dec 4) P3-2: an end at or before the start is the NEXT day
    // (a party from 11 pm to 5 am).
    const eventEnd = isOneTime && eventDateStr
      ? (() => {
          const start = new Date(`${eventDateStr}T${eventTimeStr || '00:00'}`)
          const end = new Date(`${eventDateStr}T${eventEndStr || '23:59'}`)
          if (end.getTime() <= start.getTime()) end.setDate(end.getDate() + 1)
          return end as unknown as Experience['eventEnd']
        })()
      : null
    // Regular listings: days + bookable hours. No timeSlots, no duration —
    // ever. Legacy 'scheduled' collapses into 'ongoing'.
    const scheduleType: ScheduleType = isOneTime ? 'one_time' : 'ongoing'
    const { timeSlots: _legacySlots, ...scheduleRest } = form.schedule || {}
    void _legacySlots
    const schedule = isOneTime ? null : { ...scheduleRest, hours: isStay ? null : (form.schedule?.hours || { same: { open: '09:00', close: '18:00' } }) }
    // Jordan 12-16 #7: a listing saved as opening at 00:00 was bookable at
    // 1 AM. Opening at midnight is possible but never by accident.
    if (mode !== 'unpublish' && schedule?.hours) {
      const h = schedule.hours
      const opens = [h.same?.open, ...Object.values(h.byDay || {}).map((r) => r?.open)]
      if (opens.includes('00:00') && typeof window !== 'undefined' && !window.confirm(T.midnightConfirm)) { setSaving(false); return }
    }
    if (mode === 'publish' && !form.demo && !confirmGoLive(experience, locale, form.title)) { setSaving(false); return }
    // Group size can never be inverted — clamp max up to min on save.
    const minGuests = Math.max(1, form.minGuests || 1)
    // 0 = no limit (Jordan) — preserve it; otherwise clamp to >= minGuests.
    const maxGuests = form.maxGuests === 0 ? 0 : Math.max(minGuests, form.maxGuests || minGuests)
    const status: Experience['status'] =
      mode === 'publish' ? 'published'
      : mode === 'unpublish' ? 'unpublished'
      : (experience?.status === 'published' ? 'published' : 'draft')
    // The app reads weekly hours as `availability` + `closedDays` (Samson,
    // 2026-09-10) — derived from our `schedule` on every save so both sides
    // agree without either changing its model. Null → don't write the keys.
    const appHours = availabilityFromSchedule(scheduleType, schedule)
    const menus = menuRows.filter((m) => m.url).map((m) => ({ label: m.label.trim().slice(0, 40), url: m.url, type: m.type }))
    const invitedPhones = form.private ? [...new Set(invitedText.split(/[\n,;]+/).map((v) => v.replace(/[^\d+]/g, '')).filter((v) => /^\+?\d{7,15}$/.test(v)).map((v) => (v.startsWith('+') ? v : `+${v}`)))].slice(0, 500) : []
    const dayUse = isStay && form.dayUse && form.dayUse.prices.some((r) => r.price > 0) ? { from: form.dayUse.from || '09:00', until: form.dayUse.until || '18:00', prices: form.dayUse.prices.filter((r) => r.guests > 0 && r.price > 0).sort((a, b) => a.guests - b.guests) } : null
    const extraFields = { private: !!form.private, invitedPhones, invitedUids: form.private ? invitedUids.slice(0, 2000) : [], dayUse, allowRecurring: !isOneTime && !!form.allowRecurring, womenOnly: !!form.womenOnly, guestsMustBeMembers: !!form.guestsMustBeMembers, requireTicketWhenNoFree: isOneTime ? form.requireTicketWhenNoFree !== false : null, ...(isAdmin && typeof form.palmeraCurated === 'boolean' ? { palmeraCurated: form.palmeraCurated } : {}), ...(isAdmin ? { demo: !!form.demo, ...(form.shownOn ? shownOnFields(isOneTime ? form.shownOn : 'app') : { webCheckout: isOneTime && !!form.webCheckout }), visibleTo: form.visibleTo?.length ? form.visibleTo.slice(0, 500) : null } : {}), tablePlanUrl: form.tablePlanUrl || null, totalSpots: form.totalSpots && form.totalSpots > 0 ? Math.round(form.totalSpots) : null, spotsAlertEvery: form.spotsAlertEvery && form.spotsAlertEvery >= 5 ? Math.round(form.spotsAlertEvery) : null, locationId: form.locationId ?? null, locationName: form.locationId ? (form.locationName ?? null) : null }
    const menuFields = { menus, menuUrl: menus[0]?.url ?? null, menuType: menus[0]?.type ?? null }
    await onSave(
      { ...form, ...cleanFrench(form), ...menuFields, ...extraFields, allowOthersJoining: form.allowOthersJoining !== false, scheduleType, minGuests, maxGuests, eventDate, eventEnd, schedule, optionGroups, providerId, companyId, status, active: status === 'published',
        ...(appHours ?? {}),
        duration: '', durationValue: null, durationUnit: null, // no such concept (Jordan, 2026-08-23)
        // Samson reads this one number (Dashboard Time call): hours before the
        // experience during which a guest may still cancel for a refund.
        cancelDeadlineHours: tierHours[form.cancellationPolicy?.tier || 'moderate'] ?? DEFAULT_TIER_HOURS[form.cancellationPolicy?.tier || 'moderate'] ?? null },
      groups,
    )
    } catch (e) {
      // Nothing was saved (the save is all-or-nothing). Say why, and keep the
      // editor open with the partner's work intact.
      console.error('listing save failed:', e)
      const changed = (e as Error)?.name === 'ListingChangedError'
      setSaveError(changed
        ? (locale === 'fr'
          ? 'Cette expérience a été modifiée ailleurs pendant que vous l’aviez ouverte. Rien n’a été enregistré. Fermez cette fenêtre et rouvrez l’expérience pour voir la dernière version.'
          : 'This listing was changed somewhere else while you had it open. Nothing was saved. Close this window and open the listing again to see the latest version.')
        : (locale === 'fr'
          ? 'L’enregistrement a échoué et rien n’a été modifié. Vérifiez votre connexion et réessayez.'
          : 'This did not save, and nothing was changed. Check your connection and try again.'))
    }
    setSaving(false)
  }

  // What still blocks leaving THIS step — named, not just a dead button.
  const missingBasics = (
    step === 0 ? [!form.title && T.fName, !form.category && T.fCategory, !form.city && T.fCity]
    : step === 1 ? [isPaid && !form.price && !priceFromOptions && T.fPrice]
    : []
  ).filter(Boolean) as string[]
  const groupInverted = form.maxGuests !== 0 && (form.maxGuests ?? 0) < (form.minGuests ?? 1)

  const needsReview = experience?.needsReview || []

  // Live pricing example — the listing seen the way the APP works: a group of
  // friends booking together and splitting the total.
  // A 4-friend party, clamped to the listing's own bounds (0 max = no limit).
  const exampleParty = Math.min(Math.max(form.minGuests || 1, 4), form.maxGuests ? form.maxGuests : Infinity)
  // Required choices are part of the real minimum: add each one's cheapest option.
  const requiredMin = groups.filter((g) => g.required)
    .reduce((sum, g) => sum + (g.options.length ? Math.min(...g.options.map((o) => o.price || 0)) : 0), 0)
  const exampleTotal = isPaid && form.price
    ? form.price * (form.priceUnit === 'per_person' ? exampleParty : 1) + requiredMin
    : requiredMin
  const perFriend = exampleParty > 0 ? exampleTotal / exampleParty : 0

  // ─── Step bodies ──────────────────────────────────────────────────────────
  const stepIdentity = (
    <>
      <div style={{ marginBottom: '1rem' }}>
        <label style={labelStyle}>{T.name}</label>
        <input style={inputStyle} placeholder={T.namePh} value={form.title} onChange={(e) => set('title', e.target.value)} />
      </div>

      {/* Category = the app's six mains, in product order, then the subcategory
          the member actually browses. The legacy config id is derived (see
          setMainCategory) — the old <select> over config/categories is gone. */}
      <div style={{ marginBottom: '1rem' }}>
        <label style={labelStyle}>{T.category}</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem' }}>
          {MAIN_CATEGORIES.map((m) => {
            const on = form.mainCategory === m.id
            const yours = !on && !!companyCategories?.includes(m.id)
            return (
              <button key={m.id} type="button" onClick={() => setMainCategory(m.id)} title={yours ? (locale === 'fr' ? 'Sur votre profil' : 'On your business profile') : undefined}
                style={{ padding: '0.6rem 0.5rem', borderRadius: '0.375rem', border: `1px solid ${on ? 'var(--db-gold-deep)' : yours ? 'var(--db-gold)' : 'var(--db-border)'}`,
                  background: on ? 'var(--db-gold-deep)' : 'var(--db-bg-card)', color: on ? '#ebe8db' : 'var(--db-text)',
                  fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', cursor: 'pointer', textAlign: 'center' }}>
                {m[locale === 'fr' ? 'fr' : 'en']}
              </button>
            )
          })}
        </div>
        <p style={{ ...hintStyle, margin: '0.5rem 0 0' }}>{T.subHint}</p>
      </div>

      <div style={rowStyle}>
        <div>
          <label style={labelStyle}>{T.subcategory}</label>
          <select style={{ ...inputStyle, appearance: 'none' }} value={form.subcategory ?? ''} disabled={!form.mainCategory}
            onChange={(e) => setSubcategory(e.target.value)}>
            <option value="">{T.select}</option>
            {form.mainCategory && subcategoriesFor(form.mainCategory).map((s) => (
              <option key={s.id} value={s.id}>{s[locale === 'fr' ? 'fr' : 'en']}</option>
            ))}
          </select>
          {form.mainCategory && (
            <p style={{ ...hintStyle, margin: '0.375rem 0 0' }}>
              {T.appFiles} <strong>{categoryLabel(form.mainCategory, form.subcategory, locale === 'fr' ? 'fr' : 'en')}</strong>
              {!form.subcategory && (() => {
                const s = classifyListing({ mainCategory: form.mainCategory, title: form.title, tag: form.tag }).sub
                return s ? <> · {T.appSuggests}: {categoryLabel(form.mainCategory, s, locale === 'fr' ? 'fr' : 'en')}</> : null
              })()}
            </p>
          )}
        </div>
        <div>
          <label style={labelStyle}>{T.city}</label>
          <select style={{ ...inputStyle, appearance: 'none' }} value={form.city} onChange={(e) => set('city', e.target.value)}>
            <option value="">{T.select}</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
    </>
  )

  const stepPricing = (
    <>
      <div style={{ marginBottom: '1rem' }}>
        <label style={labelStyle}>{T.howPay}</label>
        <ChoiceCards value={form.mode} onChange={(m) => set('mode', m)} options={[
          { v: 'paid' as ExperienceMode, icon: '◆', label: T.payApp, desc: T.payAppDesc },
          { v: 'reservation' as ExperienceMode, icon: '○', label: T.payFree, desc: T.payFreeDesc },
        ]} />
      </div>

      {/* Eric (Dec 4): coming soon, price on request, age limit. */}
      <div style={{ marginBottom: '1.25rem' }}>
        <label style={labelStyle}>{T.listingState}</label>
        {([
          ['comingSoon', T.comingSoon, T.comingSoonDesc],
          ['priceOnRequest', T.priceOnRequest, T.priceOnRequestDesc],
        ] as ['comingSoon' | 'priceOnRequest', string, string][]).map(([k, label, desc]) => (
          <label key={k} style={{ display: 'flex', gap: '0.625rem', alignItems: 'flex-start', marginBottom: '0.5rem', cursor: 'pointer', fontFamily: 'var(--font-sans)' }}>
            <input type="checkbox" checked={!!form[k]} style={{ marginTop: '0.2rem', accentColor: 'var(--db-gold)' }}
              onChange={(e) => setForm((p) => ({ ...p, [k]: e.target.checked,
                // A price request has nothing to pay up front.
                ...(k === 'priceOnRequest' && e.target.checked ? { mode: 'reservation' as ExperienceMode } : {}) }))} />
            <span><span style={{ fontSize: '0.8125rem', color: 'var(--db-text)' }}>{label}</span><br />
              <span style={{ fontSize: '0.6875rem', color: 'var(--db-text-muted)' }}>{desc}</span></span>
          </label>
        ))}
      </div>

      {isPaid && (
        <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'flex-start', marginBottom: '0.75rem', cursor: 'pointer', fontFamily: 'var(--font-sans)' }}>
          <input type="checkbox" checked={priceFromOptions} style={{ marginTop: '0.2rem', accentColor: 'var(--db-gold)' }}
            onChange={(e) => { setPriceFromOptions(e.target.checked); if (e.target.checked) set('price', 0) }} />
          <span><span style={{ fontSize: '0.8125rem', color: 'var(--db-text)' }}>{T.fromOptions}</span><br />
            <span style={{ fontSize: '0.6875rem', color: 'var(--db-text-muted)' }}>{T.fromOptionsHint}</span></span>
        </label>
      )}
      {isPaid && priceFromOptions && !pricedOption && (
        <p style={{ fontSize: '0.75rem', color: 'var(--db-alert)', fontFamily: 'var(--font-sans)', margin: '0 0 0.75rem' }}>{T.needPricedOption}</p>
      )}
      {zeroBookable && (
        <p role="alert" style={{ fontSize: '0.75rem', color: 'var(--db-alert)', fontFamily: 'var(--font-sans)', margin: '0 0 0.75rem' }}>{T.zeroBookable}</p>
      )}

      {isPaid && !priceFromOptions && (
        <div style={rowStyle}>
          <div>
            <label style={labelStyle}>{T.price}</label>
            <PriceInput value={form.price ?? null} onChange={(v) => set('price', v)} />
          </div>
          <div>
            <label style={labelStyle}>{T.priceIs}</label>
            <ChoiceCards value={form.priceUnit} onChange={(u) => set('priceUnit', u)} options={[
              { v: 'per_person' as PriceUnit, icon: '◍', label: T.perPerson, desc: T.perPersonDesc },
              { v: 'flat' as PriceUnit, icon: '◎', label: T.perGroup, desc: T.perGroupDesc },
            ]} />
          </div>
        </div>
      )}

      {/* Seasonal pricing (Jordan, Dec 3): hotels like Souimanga price by season. */}
      {isPaid && (() => {
        const seasons: SeasonalPrice[] = form.seasonalPrices || []
        const setSeasons = (next: SeasonalPrice[]) => set('seasonalPrices', next)
        const y = new Date().getFullYear()
        const toInput = (md: string) => (/^\d{2}-\d{2}$/.test(md || '') ? `${y}-${md}` : '')
        const fromInput = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(5) : '')
        const incomplete = seasons.some((s) => !s.start || !s.end || !(s.price > 0))
        const cell: React.CSSProperties = { ...inputStyle, marginBottom: 0 }
        return (
          <div style={{ marginBottom: '1.25rem' }}>
            <label style={labelStyle}>{T.seasons}</label>
            <p style={{ fontSize: '0.75rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', margin: '0 0 0.625rem', lineHeight: 1.5 }}>{T.seasonsHint}</p>
            {seasons.map((s, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px,1.4fr) 1fr 1fr minmax(110px,1fr) auto', gap: '0.5rem', alignItems: 'end', marginBottom: '0.5rem' }}>
                <div><span style={{ ...labelStyle, fontSize: '0.625rem' }}>{T.seasonName}</span>
                  <input style={cell} value={s.name} maxLength={60} onChange={(e) => setSeasons(seasons.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></div>
                <div><span style={{ ...labelStyle, fontSize: '0.625rem' }}>{T.seasonFrom}</span>
                  <input type="date" style={cell} value={toInput(s.start)} onChange={(e) => setSeasons(seasons.map((x, j) => j === i ? { ...x, start: fromInput(e.target.value) } : x))} /></div>
                <div><span style={{ ...labelStyle, fontSize: '0.625rem' }}>{T.seasonTo}</span>
                  <input type="date" style={cell} value={toInput(s.end)} onChange={(e) => setSeasons(seasons.map((x, j) => j === i ? { ...x, end: fromInput(e.target.value) } : x))} /></div>
                <div><span style={{ ...labelStyle, fontSize: '0.625rem' }}>{T.seasonPrice}</span>
                  <PriceInput compact value={s.price || 0} onChange={(v) => setSeasons(seasons.map((x, j) => j === i ? { ...x, price: v || 0 } : x))} /></div>
                <button type="button" onClick={() => setSeasons(seasons.filter((_, j) => j !== i))}
                  style={{ background: 'none', border: '1px solid var(--db-border)', borderRadius: '0.5rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.55rem 0.75rem', cursor: 'pointer' }}>{T.seasonRemove}</button>
              </div>
            ))}
            {incomplete && <p style={{ fontSize: '0.75rem', color: 'var(--db-alert)', fontFamily: 'var(--font-sans)', margin: '0 0 0.5rem' }}>{T.seasonBad}</p>}
            <button type="button" onClick={() => setSeasons([...seasons, { name: '', start: '', end: '', price: form.price || 0 }])}
              style={{ background: 'none', border: '1px dashed var(--db-border-gold)', borderRadius: '0.5rem', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', padding: '0.55rem 0.9rem', cursor: 'pointer' }}>{T.seasonAdd}</button>
          </div>
        )
      })()}

      {/* Eric (Dec 4) P3-6: room price by number of guests, stays only. */}
      {(form.occupancyPrices || []).length > 0 && groups.some((g) => g.kind === 'extra_guests') && (
        <p role="alert" style={{ fontSize: '0.75rem', color: 'var(--db-alert)', fontFamily: 'var(--font-sans)', margin: '0 0 0.75rem', lineHeight: 1.5 }}>{T.doubleCharge}</p>
      )}
      {isPaid && !priceFromOptions && stayListing && (() => {
        const rows = form.occupancyPrices || []
        const setRows = (next: { guests: number; price: number }[]) => set('occupancyPrices', next)
        const cell: React.CSSProperties = { ...inputStyle, marginBottom: 0 }
        return (
          <div style={{ marginBottom: '1.25rem' }}>
            <label style={labelStyle}>{T.occupancy}</label>
            <p style={{ fontSize: '0.75rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', margin: '0 0 0.625rem', lineHeight: 1.5 }}>{T.occupancyHint}</p>
            {rows.map((r, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '6rem minmax(110px,1fr) auto', gap: '0.5rem', alignItems: 'end', marginBottom: '0.5rem' }}>
                <div><span style={{ ...labelStyle, fontSize: '0.625rem' }}>{T.occGuests}</span>
                  <input type="number" min={1} style={cell} value={r.guests || ''} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, guests: Math.max(1, parseInt(e.target.value) || 1) } : x))} /></div>
                <div><span style={{ ...labelStyle, fontSize: '0.625rem' }}>{T.occPrice}</span>
                  <PriceInput compact value={r.price || 0} onChange={(v) => setRows(rows.map((x, j) => j === i ? { ...x, price: v || 0 } : x))} /></div>
                <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  style={{ background: 'none', border: '1px solid var(--db-border)', borderRadius: '0.5rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.55rem 0.75rem', cursor: 'pointer' }}>{T.seasonRemove}</button>
              </div>
            ))}
            <button type="button" onClick={() => setRows([...rows, { guests: (rows[rows.length - 1]?.guests || 0) + 1, price: form.price || 0 }])}
              style={{ background: 'none', border: '1px dashed var(--db-border-gold)', borderRadius: '0.5rem', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', padding: '0.55rem 0.9rem', cursor: 'pointer' }}>{T.occAdd}</button>
          </div>
        )
      })()}

      {/* What a group actually pays — the partner sees their pricing the way guests will. */}
      {isPaid && !!form.price && (
        <div style={{ background: 'var(--db-bg-banner)', border: '1px solid var(--db-border-gold)', borderRadius: '0.5rem', padding: '0.875rem 1rem' }}>
          <p style={{ fontSize: '0.6875rem', color: 'var(--db-gold)', letterSpacing: '0.1em', textTransform: 'uppercase', fontFamily: 'var(--font-sans)', margin: '0 0 0.375rem' }}>{T.preview}</p>
          <p style={{ fontSize: '0.8125rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', margin: 0, lineHeight: 1.6 }}>
            {T.previewLine(exampleParty, fmt(exampleTotal), fmt(perFriend))}
          </p>
        </div>
      )}

      {/* Jordan/ChatGPT #14: the partner must know their NET before publishing. */}
      {isPaid && !!form.price && commissionRate != null && (() => {
        const comm = Math.round(form.price * commissionRate)
        const row = (label: string, val: string, strong = false) => (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.375rem 0', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: strong ? 'var(--db-text)' : 'var(--db-text-muted)', fontWeight: strong ? 600 : 400 }}>
            <span>{label}</span><span>{val}</span>
          </div>
        )
        return (
          <div style={{ border: '1px solid var(--db-border-subtle)', borderRadius: '0.5rem', padding: '0.75rem 1rem', marginTop: '0.875rem' }}>
            <p style={{ fontSize: '0.6875rem', color: 'var(--db-gold)', letterSpacing: '0.1em', textTransform: 'uppercase', fontFamily: 'var(--font-sans)', margin: '0 0 0.25rem' }}>{T.netTitle} · {T.netUnit(form.priceUnit || 'per_person')}</p>
            {row(T.netGuestPays, `${fmt(form.price)} XOF`)}
            {row(`${T.netCommission} (${+(commissionRate * 100).toFixed(2)}%)`, `− ${fmt(comm)} XOF`)}
            <div style={{ borderTop: '1px solid var(--db-border-subtle)', marginTop: '0.25rem' }}>{row(T.netYouEarn, `${fmt(form.price - comm)} XOF`, true)}</div>
          </div>
        )
      })()}
    </>
  )

  const stepParty = (
    <>
      <div style={rowStyle}>
        <div><label style={labelStyle}>{T.minGroup} · {T.partyWord(form.category || '')}</label><Stepper value={form.minGuests || 1} onChange={(v) => set('minGuests', v)} /></div>
        <div><label style={labelStyle}>{T.maxGroup} · {T.partyWord(form.category || '')}</label><Stepper value={form.maxGuests ?? 1} onChange={(v) => set('maxGuests', v)} noLimit noLimitLabel={T.noLimit} unlimitedLabel={T.unlimited} /></div>
      </div>
      <p style={{ ...hintStyle, margin: '-0.5rem 0 1rem' }}>{T.partyHint}</p>
      {groupInverted && (
        <p style={{ fontSize: '0.75rem', color: 'var(--db-alert)', fontFamily: 'var(--font-sans)', margin: '-0.5rem 0 1rem' }}>{T.groupWarn}</p>
      )}
      <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', margin: '0.25rem 0 1rem', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
        <input type="checkbox" checked={form.allowOthersJoining !== false} style={{ accentColor: 'var(--db-gold)' }}
          onChange={(e) => set('allowOthersJoining', e.target.checked)} />{T.othersJoining}
      </label>
      {/* Dec 7 checklist: a "Women only" badge in the app, and a filter. */}
      <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', margin: '0 0 1rem', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
        <input type="checkbox" checked={!!form.womenOnly} style={{ accentColor: 'var(--db-gold)' }}
          onChange={(e) => set('womenOnly', e.target.checked)} />{T.womenOnly}
      </label>
      <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', margin: '0 0 1rem', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
        <input type="checkbox" checked={!!form.guestsMustBeMembers} style={{ accentColor: 'var(--db-gold)' }}
          onChange={(e) => set('guestsMustBeMembers', e.target.checked)} />{locale === 'fr' ? 'Chaque invité doit être sur Palmera' : 'Every guest must be on Palmera'}
      </label>
      {isOneTime && (
        <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', margin: '0 0 1rem', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
        <input type="checkbox" checked={form.requireTicketWhenNoFree !== false} style={{ accentColor: 'var(--db-gold)' }}
          onChange={(e) => set('requireTicketWhenNoFree', e.target.checked)} />{locale === 'fr' ? 'Billet obligatoire quand il n’y a plus d’option gratuite' : 'Ticket required once no free option is left'}
      </label>
      )}
      {isAdmin && (
        <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', margin: '0 0 1rem', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
        <input type="checkbox" checked={form.palmeraCurated ?? /palmera nights/i.test(companyName || '')} style={{ accentColor: 'var(--db-gold)' }}
          onChange={(e) => set('palmeraCurated', e.target.checked)} />{'Palmera Curated'}
      </label>
      )}
      {isAdmin && (
        <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', margin: '0 0 1rem', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
        <input type="checkbox" checked={!!form.demo} style={{ accentColor: 'var(--db-gold)' }}
          onChange={(e) => set('demo', e.target.checked)} />{'Demo: by link only, no push'}
      </label>
      )}
      {isAdmin && (
        <div style={{ margin: '0 0 1rem' }}>
          <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
            <input type="checkbox" checked={!!form.visibleTo} style={{ accentColor: 'var(--db-gold)' }} onChange={(e) => set('visibleTo', e.target.checked ? [] : null)} />{`Only selected members see it${form.visibleTo ? ` · ${form.visibleTo.length}` : ''}`}
          </label>
          {form.visibleTo && pastGuests && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem 1rem', maxHeight: '10rem', overflowY: 'auto', margin: '0.5rem 0 0 1.5rem' }}>
              {pastGuests.map((g) => (
                <label key={g.uid} style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text)' }}>
                  <input type="checkbox" checked={form.visibleTo!.includes(g.uid)} style={{ accentColor: 'var(--db-gold)' }} onChange={(e) => set('visibleTo', e.target.checked ? [...form.visibleTo!, g.uid] : form.visibleTo!.filter((u) => u !== g.uid))} />{g.name}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {isAdmin && isOneTime && (
        <fieldset style={{ border: 'none', padding: 0, margin: '0 0 1rem' }}>
          <legend style={{ ...labelStyle, padding: 0 }}>Shown on</legend>
          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
            {([['app', 'App'], ['website', 'Website'], ['both', 'Both']] as const).map(([v, label]) => (
              <label key={v} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
                <input type="radio" name="shown-on" checked={shownOnOf(form) === v} style={{ accentColor: 'var(--db-gold)' }} onChange={() => { set('shownOn', v); set('webCheckout', v !== 'app') }} />{label}
              </label>
            ))}
          </div>
          {form.shownOn === 'website' && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text-muted)', margin: '0.375rem 0 0' }}>The app hides it after its next update.</p>}
        </fieldset>
      )}
      {/* Dec 7 checklist: a live "Spots left" counter in the app, and a push to
          followers and people who saved it each time it drops by N. */}
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', margin: '0 0 1rem' }}>
        <div>
          <label style={labelStyle} htmlFor="listing-total-spots">{T.totalSpots}</label>
          <input id="listing-total-spots" inputMode="numeric" value={form.totalSpots || ''} placeholder="—"
            onChange={(e) => { const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10); set('totalSpots', n > 0 ? Math.min(100000, n) : null) }}
            style={{ ...inputStyle, width: '7rem' }} />
        </div>
        {(form.totalSpots || 0) > 0 && (
          <div>
            <label style={labelStyle} htmlFor="listing-spots-every">{T.spotsEvery}</label>
            <input id="listing-spots-every" inputMode="numeric" value={form.spotsAlertEvery || ''} placeholder="20"
              onChange={(e) => { const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10); set('spotsAlertEvery', n > 0 ? Math.min(1000, n) : null) }}
              style={{ ...inputStyle, width: '7rem' }} />
          </div>
        )}
        <p style={{ ...hintStyle, margin: 0, flexBasis: '100%' }}>{T.spotsHint}</p>
      </div>
      {/* Minimum age: its own field here, named in the step's subtitle, so it
          is found from the edit summary (Eric, Dec 6: it sat unlabelled in the
          pricing step and read as missing). */}
      <div style={{ marginTop: '0.5rem' }}>
        <label style={labelStyle} htmlFor="listing-min-age">{T.ageLimit}</label>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {[0, 16, 18, 21].map((a) => (
            <button key={a} type="button" aria-pressed={(form.minAge || 0) === a} onClick={() => set('minAge', a || null)}
              style={{ padding: '0.5rem 0.95rem', borderRadius: '999px', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', cursor: 'pointer',
                border: '1px solid var(--db-border-gold)', background: (form.minAge || 0) === a ? 'var(--db-gold)' : 'transparent',
                color: (form.minAge || 0) === a ? '#111' : 'var(--db-gold)' }}>{a ? `${a}+` : T.ageNone}</button>
          ))}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text-muted)' }}>
            {T.ageOther}
            <input id="listing-min-age" inputMode="numeric" value={form.minAge || ''} placeholder="—"
              onChange={(e) => { const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10); set('minAge', n > 0 ? Math.min(99, n) : null) }}
              style={{ ...inputStyle, width: '4rem', textAlign: 'center', padding: '0.45rem 0.25rem' }} />
            {T.ageYears}
          </span>
        </div>
        <p style={{ ...hintStyle, margin: '0.375rem 0 0' }}>{T.ageHint}</p>
      </div>
    </>
  )

  const miniLabel: React.CSSProperties = { ...labelStyle, fontSize: '0.625rem', marginBottom: '0.25rem' }
  const isStay = form.mainCategory ? form.mainCategory === 'stay' : (form.category === 'hotels' || form.category === 'villas')
  const hours = form.schedule?.hours || { same: { open: '09:00', close: '18:00' } }
  const setHours = (patch: Partial<NonNullable<Experience['schedule']>['hours']> & object) =>
    setSchedule({ hours: { ...hours, ...(patch as object) } as NonNullable<Experience['schedule']>['hours'] })
  const timeInput = (value: string, onChange: (v: string) => void) => (
    <input type="time" style={{ ...inputStyle, width: '7.5rem' }} value={value} onChange={(e) => onChange(e.target.value)} />
  )
  const stepWhenWhere = (
    <>
      {/* A listing has NO duration (Jordan). It has bookable hours (or, for
          stays, check-in/out; for events, a start→end). What a guest gets —
          2h vs 4h, 60 vs 90 min, suite vs standard — is a required CHOICE. */}
      <div style={{ marginBottom: '1rem' }}>
        <label style={labelStyle}>{T.when}</label>
        <ChoiceCards value={form.scheduleType === 'scheduled' ? 'ongoing' : form.scheduleType} onChange={(a) => set('scheduleType', a)} options={[
          { v: 'ongoing' as ScheduleType, icon: '◷', label: T.anytime, desc: T.anytimeDesc },
          { v: 'one_time' as ScheduleType, icon: '✦', label: T.oneOff, desc: T.oneOffDesc },
        ]} />
      </div>

      {!isOneTime && (
        <div style={{ marginBottom: '1rem' }}>
          <label style={labelStyle}>{T.daysRun}</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '0.875rem' }}>
            {DAYS.map((d) => (
              <button key={d} onClick={() => toggleDay(d)} style={{ padding: '7px 12px', minHeight: '36px', borderRadius: '0.375rem', border: `1px solid ${form.schedule?.days?.includes(d) ? 'var(--db-gold)' : 'var(--db-border-subtle)'}`, background: form.schedule?.days?.includes(d) ? 'rgba(190,154,86,0.15)' : 'transparent', color: form.schedule?.days?.includes(d) ? 'var(--db-gold)' : 'var(--db-text-faint)', fontSize: '0.75rem', fontFamily: 'var(--font-sans)', cursor: 'pointer' }}>{T.dayLabels[d]}</button>
            ))}
          </div>

          {isStay ? (
            <>
              <label style={labelStyle}>{T.stayTitle}</label>
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div><label style={miniLabel}>{T.checkIn}</label>{timeInput(form.checkInTime || '15:00', (v) => set('checkInTime', v))}</div>
                <div><label style={miniLabel}>{T.checkOut}</label>{timeInput(form.checkOutTime || '11:00', (v) => set('checkOutTime', v))}</div>
                <div><label style={miniLabel}>{T.minNights}</label><Stepper value={form.minNights || 1} onChange={(v) => set('minNights', v)} /></div>
              </div>
              <p style={{ ...hintStyle, margin: '0.5rem 0 0' }}>{T.stayHint}</p>
              {/* Jordan, Dec 16 #5: the room for the day, without a night. */}
              {!form.dayUse ? (
                <button type="button" onClick={() => set('dayUse', { from: '09:00', until: '18:00', prices: [{ guests: 1, price: 0 }, { guests: 2, price: 0 }] })}
                  style={{ marginTop: '0.75rem', background: 'none', border: '1px dashed var(--db-border-gold)', borderRadius: '0.5rem', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.45rem 0.8rem', cursor: 'pointer' }}>{T.dayUseAdd}</button>
              ) : (
                <div style={{ marginTop: '0.75rem', padding: '0.625rem', borderRadius: '0.375rem', background: 'var(--db-bg-banner)' }}>
                  <span style={miniLabel}>{T.dayUseTitle}</span>
                  <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <div><label style={miniLabel}>{T.dayUseFrom}</label>{timeInput(form.dayUse.from, (v) => set('dayUse', { ...form.dayUse!, from: v }))}</div>
                    <div><label style={miniLabel}>{T.dayUseUntil}</label>{timeInput(form.dayUse.until, (v) => set('dayUse', { ...form.dayUse!, until: v }))}</div>
                    {form.dayUse.prices.map((r, ri) => (
                      <div key={ri}><label style={miniLabel}>{r.guests} {T.occGuests}</label>
                        <PriceInput compact value={r.price || 0} onChange={(v) => set('dayUse', { ...form.dayUse!, prices: form.dayUse!.prices.map((x, j) => (j === ri ? { ...x, price: v || 0 } : x)) })} /></div>
                    ))}
                    <button type="button" onClick={() => set('dayUse', null)} style={{ background: 'none', border: '1px solid var(--db-border)', borderRadius: '0.5rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.45rem 0.8rem', cursor: 'pointer' }}>{T.seasonRemove}</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <label style={labelStyle}>{T.hoursTitle}</label>
              {!hoursByDay ? (
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <div><label style={miniLabel}>{T.hoursFrom}</label>{timeInput(hours.same.open, (v) => setHours({ same: { ...hours.same, open: v } }))}</div>
                  <div><label style={miniLabel}>{T.hoursTo}</label>{timeInput(hours.same.close, (v) => setHours({ same: { ...hours.same, close: v } }))}</div>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '0.5rem' }}>
                  {DAYS.filter((d) => !form.schedule?.days?.length || form.schedule.days.includes(d)).map((d) => {
                    const r = hours.byDay?.[d] === undefined ? hours.same : hours.byDay[d]
                    return (
                      <div key={d} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ width: '3rem', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text-muted)' }}>{T.dayLabels[d]}</span>
                        {r ? (<>
                          {timeInput(r.open, (v) => setHours({ byDay: { ...(hours.byDay || {}), [d]: { ...r, open: v } } }))}
                          <span style={{ color: 'var(--db-text-faint)' }}>→</span>
                          {timeInput(r.close, (v) => setHours({ byDay: { ...(hours.byDay || {}), [d]: { ...r, close: v } } }))}
                          <button onClick={() => setHours({ byDay: { ...(hours.byDay || {}), [d]: null } })} style={{ background: 'transparent', border: 'none', color: 'var(--db-text-faint)', fontSize: '0.6875rem', fontFamily: 'var(--font-sans)', textDecoration: 'underline', cursor: 'pointer' }}>{T.closed}</button>
                        </>) : (
                          <button onClick={() => setHours({ byDay: { ...(hours.byDay || {}), [d]: { ...hours.same } } })} style={{ background: 'transparent', border: '1px dashed var(--db-border-subtle)', color: 'var(--db-text-faint)', fontSize: '0.6875rem', fontFamily: 'var(--font-sans)', padding: '0.3rem 0.6rem', borderRadius: '0.375rem', cursor: 'pointer' }}>{T.closed} · +</button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              <button onClick={() => { setHoursByDay((v) => !v); if (hoursByDay) setHours({ byDay: undefined }) }}
                style={{ marginTop: '0.625rem', background: 'transparent', border: 'none', color: 'var(--db-gold)', fontSize: '0.6875rem', fontFamily: 'var(--font-sans)', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>
                {hoursByDay ? T.hoursSame : T.hoursByDay}
              </button>
              <p style={{ ...hintStyle, margin: '0.625rem 0 0' }}>{T.hoursHint}</p>
            </>
          )}
        </div>
      )}

      {isOneTime && (
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <div>
            <label style={labelStyle}>{T.eventDate}</label>
            <input type="date" style={inputStyle} value={eventDateStr} onChange={(e) => setEventDateStr(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}>{T.startTime}</label>
            {timeInput(eventTimeStr, setEventTimeStr)}
          </div>
          <div>
            <label style={labelStyle}>{T.eventEnd}</label>
            {timeInput(eventEndStr, setEventEndStr)}
          </div>
        </div>
      )}

      <div style={rowStyle}>
        <div><label style={labelStyle}>{T.where}</label><input style={inputStyle} placeholder={T.wherePh} value={form.location} onChange={(e) => set('location', e.target.value)} /></div>
      </div>

      {sites.length > 0 && (
        <div style={{ marginBottom: '1rem' }}>
          <label style={labelStyle} htmlFor="listing-site">{T.site}</label>
          <select id="listing-site" style={inputStyle} value={form.locationId || ''} onChange={(e) => {
            const site = sites.find((x) => x.id === e.target.value)
            // Choosing a place fills the address and the pin from it.
            setForm((p) => (site ? { ...p, locationId: site.id, locationName: site.name, location: site.address || p.location, mapsLink: site.mapsLink || p.mapsLink, lat: site.lat ?? p.lat, lng: site.lng ?? p.lng } : { ...p, locationId: null, locationName: null }))
          }}>
            <option value="">{T.siteNone}</option>
            {sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
      )}
      <div style={{ marginBottom: '1rem' }}>
        <label style={labelStyle}>{T.maps} {!form.mapsLink && <span style={{ color: 'var(--db-alert)' }}>{T.needPub}</span>}</label>
        <input style={inputStyle} type="url" placeholder={T.mapsPh}
          value={form.mapsLink || ''}
          onChange={(e) => {
            const link = e.target.value.trim() || null
            // Derive the app's map pin from the link when the URL carries
            // coordinates; short links resolve app-side, so lat/lng may stay null.
            const coords = link ? parseMapsLink(link) : null
            setForm((p) => ({ ...p, mapsLink: link, lat: coords?.lat ?? (link ? p.lat : null), lng: coords?.lng ?? (link ? p.lng : null) }))
          }} />
        <p style={hintStyle}>
          {T.mapsHint}
          {form.mapsLink && (form.lat != null ? T.pinOk : pinLooking ? T.pinLooking : <span style={{ color: 'var(--db-alert)' }}>{T.pinPending}</span>)}
        </p>
        {/* Eric (Dec 4, item 15): a venue with no clean link gets a pin instead. */}
        <div style={{ marginTop: '0.625rem' }}>
          <button type="button" aria-expanded={showMap} onClick={() => setShowMap((v) => !v)}
            style={{ padding: '0.5rem 0.875rem', borderRadius: '0.375rem', border: '1px solid var(--db-border-gold)', background: 'transparent', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', cursor: 'pointer' }}>
            {showMap ? T.mapClose : T.mapOpen}
          </button>
          {!showMap && <span style={{ ...hintStyle, marginLeft: '0.625rem' }}>{T.mapOr}</span>}
          {showMap && (
            <div style={{ marginTop: '0.625rem' }}>
              <MapPinPicker lat={form.lat ?? null} lng={form.lng ?? null} city={form.city} locale={locale === 'fr' ? 'fr' : 'en'}
                onPick={(pin) => setForm((p) => {
                  // The link follows the pin only when it is empty or was
                  // written from a pin; a link the partner pasted is kept.
                  const ours = !p.mapsLink || p.mapsLink.startsWith('https://www.google.com/maps/search/?api=1&query=')
                  return { ...p, lat: pin?.lat ?? null, lng: pin?.lng ?? null, mapsLink: ours ? (pin ? mapsLinkFor(pin.lat, pin.lng) : null) : p.mapsLink }
                })} />
            </div>
          )}
        </div>
      </div>
    </>
  )

  const stepPhotos = (
    <>
      {(form.tablePlanUrl || groups.some((g) => g.kind === 'tables')) && (
        <div style={{ marginBottom: '1rem' }}>
          <label style={labelStyle}>{locale === 'fr' ? 'Plan des tables' : 'Table plan'}</label>
          <PhotoUpload uid={uploadUid} label={locale === 'fr' ? 'Plan des tables' : 'Table plan'} fieldName={`experience_${experience?.id || 'new'}_tableplan`} existingUrl={form.tablePlanUrl || ''} onUploaded={(url) => set('tablePlanUrl', url)} />
          {form.tablePlanUrl && <button type="button" onClick={() => set('tablePlanUrl', null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', textDecoration: 'underline', padding: '0.25rem 0' }}>{locale === 'fr' ? 'Retirer le plan' : 'Remove the plan'}</button>}
        </div>
      )}
      <div style={{ marginBottom: '1rem' }}>
        <label style={labelStyle}>{T.mainPhoto} {!form.img && <span style={{ color: 'var(--db-alert)' }}>{T.needPub}</span>}</label>
        <PhotoUpload uid={uploadUid} label={T.mainPhoto} fieldName={`experience_${experience?.id || 'new'}_hero`} existingUrl={form.img} onUploaded={(url) => set('img', url)} hint={T.photoHint} />
        {form.img && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '-0.25rem' }}>
            {/* The apps show the main photo as a square, cut from the centre. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={form.img} alt="" style={{ width: '5.5rem', height: '5.5rem', objectFit: 'cover', borderRadius: '0.75rem', border: '1px solid var(--db-border)' }} />
            <span style={hintStyle}>{T.squarePreview}</span>
          </div>
        )}
      </div>
      {isOneTime && form.webCheckout && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))', gap: '0 1rem' }}>
          {([['webPhoto', locale === 'fr' ? 'Photo du site, ordinateur' : 'Website photo, desktop'], ['webPhotoPhone', locale === 'fr' ? 'Photo du site, téléphone' : 'Website photo, phone']] as const).map(([k, label]) => (
            <div key={k}>
              <PhotoUpload key={form[k] ? 'set' : 'none'} uid={uploadUid} label={label} fieldName={`experience_${experience?.id || 'new'}_${k}`} existingUrl={form[k] || ''} onUploaded={(url) => set(k, url)} />
              {form[k] && <button type="button" onClick={() => set(k, null)} style={{ background: 'none', border: 'none', padding: '0 0 0.75rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', textDecoration: 'underline', cursor: 'pointer' }}>{locale === 'fr' ? 'Retirer' : 'Remove'}</button>}
            </div>
          ))}
        </div>
      )}
      <div style={{ marginBottom: '1.25rem' }}>
        <label style={labelStyle}>{T.morePhotos}</label>
        <p style={{ ...hintStyle, margin: '0 0 0.5rem' }}>{T.videoHint}</p>
        <GalleryUpload allowVideo uid={uploadUid} value={form.gallery || []} onChange={(urls) => set('gallery', urls)}
          promoteLabel={T.makeMain}
          onPromote={(url) => setForm((f) => ({
            // Swap: the chosen gallery photo becomes the hero; the old hero
            // (if any) takes its place so nothing is lost.
            ...f, img: url,
            gallery: (f.gallery || []).map((g) => (g === url ? (f.img || '') : g)).filter(Boolean),
          }))} />
      </div>

      <div style={{ marginBottom: '1rem' }}>
        {/* Menu: wherever the app shows its Menu button (restaurants, cafés,
            beach clubs, nightclubs, lounges, parties), for the partner and for
            an admin alike. A menu already attached stays reachable so it can
            be replaced or removed. Optional; PDF or image. */}
        {(takesMenu(form) || menuRows.length > 0) && (
          <div style={{ marginBottom: '1.25rem' }}>
            <label style={labelStyle}>{T.menuLabel}</label>
            <p style={{ ...hintStyle, margin: '0 0 0.625rem' }}>{T.menuHint}</p>
            {(() => {
              // One row per menu; the first is the one older app builds show.
              const list = menuRows.length ? menuRows : [{ key: 'm0', label: '', url: '', type: 'image' as const }]
              const put = (next: typeof menuRows) => setMenuRows(next)
              return (
                <>
                  {list.map((m, i) => (
                    <div key={m.key} style={{ marginBottom: '0.75rem' }}>
                      {list.length > 1 && (
                        <input aria-label={T.menuName} placeholder={T.menuNamePh} value={m.label} maxLength={40} style={{ ...inputStyle, marginBottom: '0.5rem', maxWidth: '16rem' }}
                          onChange={(e) => put(list.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} />
                      )}
                      <MenuUpload uid={uploadUid} fieldName={`experience_${experience?.id || 'new'}_menu`}
                        existingUrl={m.url || null} existingKind={m.type}
                        onUploaded={(url, kind) => put(list.map((x, k) => (k === i ? { ...x, url, type: kind } : x)))}
                        onRemove={() => put(list.filter((_, k) => k !== i))} />
                    </div>
                  ))}
                  {list.every((m) => m.url) && list.length < 4 && (
                    <button type="button" onClick={() => put([...list, { key: `m${Date.now()}`, label: '', url: '', type: 'image' }])}
                      style={{ background: 'none', border: 'none', padding: 0, color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', cursor: 'pointer' }}>{T.addMenu}</button>
                  )}
                </>
              )
            })()}
          </div>
        )}
        <label style={labelStyle}>{T.describe}</label>
        <p style={{ ...hintStyle, margin: '-0.25rem 0 0.5rem' }}>{T.descGuide}</p>
        <textarea style={{ ...inputStyle, height: '110px', resize: 'vertical' }} placeholder={T.describePh} value={form.description} onChange={(e) => set('description', e.target.value)} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', margin: '0.75rem 0 0.375rem' }}>
          <label style={{ ...labelStyle, margin: 0 }} htmlFor="desc-other">{T.otherLang}</label>
          <button type="button" onClick={translate} disabled={trBusy || !(form.description || '').trim()} style={{ background: 'transparent', border: 'none', padding: 0, color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', cursor: 'pointer', opacity: trBusy || !(form.description || '').trim() ? 0.5 : 1 }}>{trBusy ? T.translating : T.translate}</button>
        </div>
        <textarea id="desc-other" style={{ ...inputStyle, height: '90px', resize: 'vertical' }} value={form.descriptionI18n?.[otherLang] || ''} onChange={(e) => setForm((p) => ({ ...p, descriptionI18n: { ...(p.descriptionI18n || {}), [otherLang]: e.target.value } }))} />
        {trError && <p role="alert" style={{ margin: '0.375rem 0 0', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-alert)' }}>{trError}</p>}
      </div>
      <div style={rowStyle}>
        <div><label style={labelStyle}>{T.included}</label><textarea style={{ ...inputStyle, height: '80px', resize: 'vertical' }} placeholder={T.includedPh} value={listText.includes} onChange={(e) => setList('includes', e.target.value)} /><p style={hintStyle}>{T.includedHint}</p></div>
        <div><label style={labelStyle}>{T.notIncluded}</label><textarea style={{ ...inputStyle, height: '80px', resize: 'vertical' }} placeholder={T.notIncludedPh} value={listText.excludes} onChange={(e) => setList('excludes', e.target.value)} /></div>
      </div>
      <div style={rowStyle}>
        <div><label style={labelStyle}>{T.highlights}</label><textarea style={{ ...inputStyle, height: '70px', resize: 'vertical' }} value={listText.highlights} onChange={(e) => setList('highlights', e.target.value)} /><p style={hintStyle}>{T.highlightsHint}</p></div>
        <div><label style={labelStyle}>{T.dress}</label><input style={inputStyle} placeholder={T.dressPh} value={form.dressCode || ''} onChange={(e) => set('dressCode', e.target.value || null)} /></div>
      </div>
      <div style={{ marginBottom: '0.5rem' }}>
        <label style={labelStyle}>{T.langs}</label>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {LANGUAGES.map((lang) => (
            <button key={lang} onClick={() => toggleLanguage(lang)} style={{ padding: '6px 14px', borderRadius: '0.25rem', border: `1px solid ${form.languages?.includes(lang) ? 'var(--db-gold)' : 'var(--db-border-subtle)'}`, background: form.languages?.includes(lang) ? 'rgba(190,154,86,0.15)' : 'transparent', color: form.languages?.includes(lang) ? 'var(--db-gold)' : 'var(--db-text-faint)', fontSize: '0.8125rem', fontFamily: 'var(--font-sans)', cursor: 'pointer' }}>{T.langLabels[lang]}</button>
          ))}
        </div>
      </div>
    </>
  )

  const stepBooking = (
    <>
      <div style={{ marginBottom: '1rem' }}>
        <label style={labelStyle}>{T.whenBooks}</label>
        <ChoiceCards value={form.confirmationType} onChange={(c) => set('confirmationType', c)} options={[
          { v: 'instant' as ConfirmationType, icon: '⚡', label: T.instant, desc: T.instantDesc },
          { v: 'provider_confirmed' as ConfirmationType, icon: '✓', label: T.approve, desc: T.approveDesc },
        ]} />
      </div>
      <div style={{ marginBottom: '1rem', display: 'grid', gap: '0.5rem' }}>
        <label style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
          <input type="checkbox" checked={!!form.private} style={{ accentColor: 'var(--db-gold)' }} onChange={(e) => set('private', e.target.checked)} />
          {T.privateEvent} <span style={{ fontSize: '0.6875rem', color: 'var(--db-text-muted)' }}>{T.privateHint}</span>
        </label>
        {form.private && pastGuests && pastGuests.length > 0 && (
          <div style={{ padding: '0.625rem', borderRadius: '0.375rem', background: 'var(--db-bg-banner)' }}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.375rem' }}>
              <span style={{ ...miniLabel, marginBottom: 0 }}>{T.pastGuests}</span>
              <span style={{ ...hintStyle, margin: 0 }}>{T.pastCount(invitedUids.filter((u) => pastGuests.some((g) => g.uid === u)).length)}</span>
              <button type="button" onClick={() => setInvitedUids(pastGuests.map((g) => g.uid))} style={{ marginLeft: 'auto', background: 'none', border: '1px solid var(--db-border)', borderRadius: '0.5rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.3rem 0.7rem', cursor: 'pointer' }}>{T.pastAll}</button>
              <button type="button" onClick={() => setInvitedUids([])} style={{ background: 'none', border: '1px solid var(--db-border)', borderRadius: '0.5rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.3rem 0.7rem', cursor: 'pointer' }}>{T.pastNone}</button>
            </div>
            <div style={{ maxHeight: '9rem', overflowY: 'auto', display: 'grid', gap: '0.125rem' }}>
              {pastGuests.map((g) => (
                <label key={g.uid} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
                  <input type="checkbox" checked={invitedUids.includes(g.uid)} style={{ accentColor: 'var(--db-gold)' }}
                    onChange={(e) => setInvitedUids(e.target.checked ? [...invitedUids, g.uid] : invitedUids.filter((u) => u !== g.uid))} />{g.name}
                </label>
              ))}
            </div>
          </div>
        )}
        {form.private && (
          <textarea aria-label={T.invited} placeholder={`${T.invited}\n+221 77 000 00 00`} value={invitedText} onChange={(e) => setInvitedText(e.target.value)} style={{ ...inputStyle, height: '5.5rem', resize: 'vertical' }} />
        )}
        {/* Never on a one-off event (Jordan, Dec 15 Part 2). */}
        <label style={{ display: isOneTime ? 'none' : 'flex', gap: '0.625rem', alignItems: 'center', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>
          <input type="checkbox" checked={!!form.allowRecurring} style={{ accentColor: 'var(--db-gold)' }} onChange={(e) => set('allowRecurring', e.target.checked)} />{T.recurring}
        </label>
      </div>

      <div style={{ marginBottom: '1.25rem' }}>
        <label style={labelStyle}>{T.cancelPolicy} {needsReview.includes('cancellationTier') && <span style={{ color: 'var(--db-alert)' }}>{T.confirmTier}</span>}</label>
        <div style={{ marginBottom: '0.625rem' }}>
          <ChoiceCards columns={2} value={form.cancellationPolicy?.tier} onChange={(t) => setCancelTier(t)} options={CANCELLATION_TIERS.map((t) => ({
            v: t, icon: t === 'flexible' ? '◌' : t === 'moderate' ? '◑' : t === 'strict' || t === 'firm' ? '●' : '◆',
            label: T.tierLabels[t], desc: T.cancelDesc(tierHours[t] ?? DEFAULT_TIER_HOURS[t]),
          }))} />
        </div>
        <input style={inputStyle} placeholder={T.notesPh} value={form.cancellationPolicy?.customNotes || ''}
          onChange={(e) => setForm((p) => ({ ...p, cancellationPolicy: { tier: p.cancellationPolicy?.tier || 'moderate', customNotes: e.target.value || null, policyVersion: p.cancellationPolicy?.policyVersion || 'v1' } }))} />
      </div>
    </>
  )

  const APP_PREV = { sheet: '#0E2233', gold: '#E9BC4F', cream: '#F3EBD8', dim: 'rgba(243,235,216,0.65)', line: 'rgba(243,235,216,0.12)' }
  const suggestions = SUGGEST[form.category || ''] || SUGGEST_DEFAULT
  const chipName = (sg: { fr: string; en: string }) => (locale === 'fr' ? sg.fr : sg.en).replace(/\s*\(.*\)$/, '')

  const addSetBtn: React.CSSProperties = { background: 'transparent', border: '1px solid var(--db-border-gold)', borderRadius: '0.25rem', color: 'var(--db-gold)', fontSize: '0.75rem', fontFamily: 'var(--font-sans)', padding: '0.3125rem 0.75rem', cursor: 'pointer' }

  const stepAddons = (
    <>
      {/* The optionGroups data — NEVER called "groups" in the UI; in this
          product, "group" means the guests' party. Question-first (Airbnb
          lens): the partner answers a plain question about their business and
          the data shape falls out of the answer. */}
      <div>
        {groups.length === 0 ? (
          <>
            <label style={{ ...labelStyle, fontSize: '0.8125rem', textTransform: 'none', letterSpacing: 0, color: 'var(--db-text)', marginBottom: '0.75rem' }}>{T.ao_q}</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '0.625rem', marginBottom: '1.125rem' }}>
              {([['choice', T.ao_card_choice_t, T.ao_card_choice_d, '◉'], ['extras', T.ao_card_extras_t, T.ao_card_extras_d, '✚']] as [SetKind, string, string, string][]).map(([k, ct, cd, icon]) => (
                <button key={k} onClick={() => addGroupNamed(k, '')}
                  className="pf-glass"
                  style={{ textAlign: 'left', padding: '1rem', borderRadius: '0.5rem', cursor: 'pointer' }}>
                  <div style={{ fontSize: '1.125rem', color: 'var(--db-gold)', marginBottom: '0.375rem' }}>{icon}</div>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', color: 'var(--db-text)', marginBottom: '0.25rem' }}>{ct}</div>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: '0.6875rem', color: 'var(--db-text-ghost)', lineHeight: 1.5 }}>{cd}</div>
                </button>
              ))}
            </div>
            <p style={{ ...hintStyle, margin: '0 0 0.5rem' }}>{T.ao_suggest}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.125rem' }}>
              {suggestions.map((sg) => (
                <button key={sg.fr} onClick={() => addGroupNamed(sg.kind, chipName(sg))}
                  style={{ background: 'transparent', border: '1px solid var(--db-border-gold)', borderRadius: '999px', color: 'var(--db-gold)', fontSize: '0.75rem', fontFamily: 'var(--font-sans)', padding: '0.375rem 0.875rem', cursor: 'pointer' }}>
                  {locale === 'fr' ? sg.fr : sg.en}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.125rem' }}>
              <button onClick={() => addPreset('tickets')} style={addSetBtn}>{T.presetTickets}</button>
              <button onClick={() => addPreset('tables')} style={addSetBtn}>{T.presetTables}</button>
              {stayListing && <button onClick={() => addPreset('extra_guests')} style={addSetBtn}>{T.presetExtraGuests}</button>}
            </div>
            <p style={hintStyle}>{T.ao_optional}</p>
          </>
        ) : (
          <>
            <label style={{ ...labelStyle, marginBottom: '0.75rem' }}>{T.addons}</label>
            {groups.map((g, gi) => {
              const kind = kindOf(g)
              return (
              <div key={g.id} className="pf-glass"
                draggable
                onDragStart={() => setDragIdx(gi)}
                onDragOver={(ev) => ev.preventDefault()}
                onDrop={(ev) => { ev.preventDefault(); if (dragIdx !== null) moveGroup(dragIdx, gi); setDragIdx(null) }}
                onDragEnd={() => setDragIdx(null)}
                style={{ borderRadius: '0.5rem', padding: '1rem', marginBottom: '0.875rem', opacity: dragIdx === gi ? 0.5 : 1 }}>
                {groups.length > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.625rem' }}>
                    <span title={T.reorder} style={{ cursor: 'grab', color: 'var(--db-gold)', fontSize: '1.125rem', letterSpacing: '2px', padding: '0 0.25rem', borderRadius: '0.25rem', background: 'rgba(190,154,86,0.12)' }}>⠿</span>
                    <span style={{ fontSize: '0.6875rem', color: 'var(--db-text-ghost)', fontFamily: 'var(--font-sans)', flex: 1 }}>{T.reorder}</span>
                    <button onClick={() => moveGroup(gi, gi - 1)} disabled={gi === 0}
                      style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid var(--db-border-subtle)', background: 'transparent', color: 'var(--db-text-faint)', cursor: gi === 0 ? 'default' : 'pointer', opacity: gi === 0 ? 0.35 : 1, fontSize: '0.75rem' }}>↑</button>
                    <button onClick={() => moveGroup(gi, gi + 1)} disabled={gi === groups.length - 1}
                      style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid var(--db-border-subtle)', background: 'transparent', color: 'var(--db-text-faint)', cursor: gi === groups.length - 1 ? 'default' : 'pointer', opacity: gi === groups.length - 1 ? 0.35 : 1, fontSize: '0.75rem' }}>↓</button>
                  </div>
                )}
                {/* The kind stays a visible two-card pick — same cards as the
                    empty state, same idiom as every other wizard step. Tapping
                    the other card switches; the guest preview below flips
                    instantly, so the consequence is shown, not confirmed. */}
                <div style={{ marginBottom: '0.75rem' }}>
                  <ChoiceCards value={kind} onChange={(k) => setKind(g.id, k)} options={[
                    { v: 'choice' as SetKind, icon: '◉', label: T.ao_card_choice_t, desc: T.ao_kind_choice_d },
                    { v: 'extras' as SetKind, icon: '✚', label: T.ao_card_extras_t, desc: T.ao_kind_extras_d },
                  ]} />
                </div>
                {kind === 'extras' && (
                  <div style={{ marginBottom: '0.75rem' }}>
                    <label style={labelStyle}>{T.setType}</label>
                    <select style={{ ...inputStyle, appearance: 'none' }} value={g.kind || ''}
                      onChange={(e) => updateGroup(g.id, { kind: (e.target.value || null) as OptionGroupKind | null })}>
                      <option value="">{T.typeStandard}</option>
                      <option value="tickets">{T.typeTickets}</option>
                      <option value="tables">{T.typeTables}</option>
                      <option value="bottles">{T.typeBottles}</option>
                      <option value="extra_guests">{T.typeExtraGuests}</option>
                    </select>
                  </div>
                )}
                <div style={{ marginBottom: '0.75rem' }}>
                  <label style={labelStyle}>{kind === 'choice' ? T.setNameChoice : T.setNameExtras}</label>
                  <input style={inputStyle} placeholder={kind === 'choice' ? T.setNameChoicePh : T.setNameExtrasPh} value={g.name} onChange={(e) => updateGroup(g.id, { name: e.target.value })} />
                </div>

                {g.options.map((o, i) => {
                  const optKey = o.id || `${g.id}_opt${i}`
                  return (
                  <div key={i} style={{ border: '1px solid var(--db-border-subtle)', borderRadius: '0.375rem', padding: '0.625rem', marginBottom: '0.5rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'flex-end' }}>
                      <div style={{ flex: '2 1 9rem' }}>
                        <label style={miniLabel}>{T.ao_optName}</label>
                        <input style={inputStyle} placeholder={kind === 'choice' ? T.optNamePhChoice : T.optNamePhExtras} value={o.name} onChange={(e) => updateOptionAt(g.id, i, { name: e.target.value })} />
                      </div>
                      <div style={{ flex: '1 1 11rem' }}>
                        <label style={miniLabel}>{T.ao_optPrice}</label>
                        {(o.occupancyPrices?.length ?? 0) > 0 && guestPricesAllowed(g)
                          ? <div style={{ ...inputStyle, color: 'var(--db-text-muted)' }}>{T.optFrom(fmt(o.price || 0))}</div>
                          : <PriceInput compact value={o.price || 0} onChange={(v) => updateOptionAt(g.id, i, { price: v || 0 })} />}
                      </div>
                      <button onClick={() => moveOption(g.id, i, i - 1)} disabled={i === 0}
                        style={{ background: 'transparent', border: 'none', color: i === 0 ? 'var(--db-border-subtle)' : 'var(--db-text-faint)', fontSize: '0.8125rem', cursor: i === 0 ? 'default' : 'pointer', padding: '0 0.25rem 0.625rem' }}>↑</button>
                      <button onClick={() => moveOption(g.id, i, i + 1)} disabled={i === g.options.length - 1}
                        style={{ background: 'transparent', border: 'none', color: i === g.options.length - 1 ? 'var(--db-border-subtle)' : 'var(--db-text-faint)', fontSize: '0.8125rem', cursor: i === g.options.length - 1 ? 'default' : 'pointer', padding: '0 0.25rem 0.625rem' }}>↓</button>
                      <button onClick={() => removeOption(g.id, i)} style={{ background: 'transparent', border: 'none', color: 'var(--db-alert)', fontSize: '1rem', cursor: 'pointer', padding: '0 0.5rem 0.625rem' }}>×</button>
                    </div>
                    <input style={{ ...inputStyle, marginTop: '0.5rem' }} placeholder={T.optDescPh} value={o.description || ''} onChange={(e) => updateOptionAt(g.id, i, { description: e.target.value })} />
                    {/* Eric (Dec 6): a price per number of guests, like a
                        hotel rate card. `price` follows the smallest party so
                        the sort and the "from" price stay right. */}
                    {/* Jordan, Dec 16 #4: a child's price that follows the meal plan. */}
                    {g.kind === 'extra_guests' && (() => {
                      const rows = o.pricesByPlan || []
                      const planSets = groups.filter((x) => x.id !== g.id && guestPricesAllowed(x) && x.options.some((p) => p.name.trim()))
                      const btn: React.CSSProperties = { background: 'none', border: '1px dashed var(--db-border-gold)', borderRadius: '0.5rem', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.45rem 0.8rem', cursor: 'pointer' }
                      if (rows.length === 0) return planSets.length === 0 ? null : (
                        <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {planSets.map((ps) => (
                            <button key={ps.id} type="button" style={btn}
                              onClick={() => updateOptionAt(g.id, i, { pricesByPlan: ps.options.filter((p) => p.name.trim()).map((p) => ({ optionId: p.id ?? null, plan: p.name.trim(), price: o.price || 0 })) })}>{T.byPlanAdd(ps.name || '…')}</button>
                          ))}
                        </div>
                      )
                      return (
                        <div style={{ marginTop: '0.625rem', padding: '0.625rem', borderRadius: '0.375rem', background: 'var(--db-bg-banner)' }}>
                          <span style={miniLabel}>{T.byPlanTitle}</span>
                          {rows.map((r, ri) => (
                            <div key={ri} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px,1fr) minmax(110px,1fr)', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem' }}>
                              <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>{r.plan}</span>
                              <PriceInput compact value={r.price || 0} onChange={(v) => updateOptionAt(g.id, i, { pricesByPlan: rows.map((x, j) => (j === ri ? { ...x, price: v || 0 } : x)) })} />
                            </div>
                          ))}
                          <button type="button" onClick={() => updateOptionAt(g.id, i, { pricesByPlan: null })} style={{ background: 'none', border: '1px solid var(--db-border)', borderRadius: '0.5rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.45rem 0.8rem', cursor: 'pointer' }}>{T.seasonRemove}</button>
                        </div>
                      )
                    })()}
                    {guestPricesAllowed(g) && (() => {
                      const rows = o.occupancyPrices || []
                      const setRows = (next: { guests: number; price: number }[]) => {
                        const first = [...next].sort((a, b) => a.guests - b.guests)[0]
                        updateOptionAt(g.id, i, { occupancyPrices: next, ...(first ? { price: first.price } : {}) })
                      }
                      const dashed: React.CSSProperties = { background: 'none', border: '1px dashed var(--db-border-gold)', borderRadius: '0.5rem', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.45rem 0.8rem', cursor: 'pointer' }
                      const plain: React.CSSProperties = { background: 'none', border: '1px solid var(--db-border)', borderRadius: '0.5rem', color: 'var(--db-text-muted)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', padding: '0.45rem 0.8rem', cursor: 'pointer' }
                      if (rows.length === 0) return (
                        <div style={{ marginTop: '0.5rem' }}>
                          <button type="button" style={dashed}
                            onClick={() => setRows([{ guests: 1, price: o.price || 0 }, { guests: 2, price: o.price || 0 }])}>{T.optByGuests}</button>
                        </div>
                      )
                      return (
                        <div style={{ marginTop: '0.625rem', padding: '0.625rem', borderRadius: '0.375rem', background: 'var(--db-bg-banner)' }}>
                          <span style={miniLabel}>{T.optByGuestsTitle}</span>
                          <p style={{ ...hintStyle, margin: '0 0 0.5rem' }}>{T.optByGuestsHint}</p>
                          {rows.map((r, ri) => (
                            <div key={ri} style={{ display: 'grid', gridTemplateColumns: '5rem minmax(110px,1fr) auto', gap: '0.5rem', alignItems: 'end', marginBottom: '0.5rem' }}>
                              <div><span style={miniLabel}>{T.occGuests}</span>
                                <input type="number" min={1} max={50} style={{ ...inputStyle, marginBottom: 0 }} value={r.guests || ''}
                                  onChange={(e) => setRows(rows.map((x, j) => j === ri ? { ...x, guests: Math.min(50, Math.max(1, parseInt(e.target.value) || 1)) } : x))} /></div>
                              <div><span style={miniLabel}>{o.perNight ? T.occPrice : T.ao_optPrice}</span>
                                <PriceInput compact value={r.price || 0} onChange={(v) => setRows(rows.map((x, j) => j === ri ? { ...x, price: v || 0 } : x))} /></div>
                              <button type="button" style={plain} onClick={() => setRows(rows.filter((_, j) => j !== ri))}>{T.seasonRemove}</button>
                            </div>
                          ))}
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                            <button type="button" style={dashed}
                              onClick={() => setRows([...rows, { guests: Math.min(50, Math.max(0, ...rows.map((x) => x.guests)) + 1), price: rows[rows.length - 1]?.price || 0 }])}>{T.occAdd}</button>
                            <button type="button" style={plain} onClick={() => setRows([])}>{T.optOnePrice}</button>
                          </div>
                        </div>
                      )
                    })()}
                    {/* Eric (Dec 4): per night, people included, cut-off time. */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem 1.25rem', alignItems: 'flex-end', marginTop: '0.625rem' }}>
                      {/* Max quantity sits on its own line with its own − / +,
                          away from the price buttons: a tap meant for one was
                          changing the other (Eric, Dec 4, item 13). */}
                      {kind === 'extras' && (() => {
                        const q = Math.max(1, o.maxQuantityPerBooking || 1)
                        const setQ = (n: number) => updateOptionAt(g.id, i, { maxQuantityPerBooking: Math.min(99, Math.max(1, n)) })
                        const sb: React.CSSProperties = { width: '1.875rem', height: '1.875rem', borderRadius: '50%', border: '1px solid var(--db-border-gold)', background: 'transparent', color: 'var(--db-text)', fontSize: '1rem', lineHeight: 1, cursor: 'pointer' }
                        return (
                          <div>
                            <label style={miniLabel}>{T.optMax}</label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <button type="button" aria-label={`${T.optMax} −`} onClick={() => setQ(q - 1)} disabled={q <= 1} style={{ ...sb, opacity: q <= 1 ? 0.35 : 1 }}>−</button>
                              <input inputMode="numeric" aria-label={T.optMax} value={q} onChange={(e) => setQ(parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 1)}
                                style={{ ...inputStyle, width: '3.25rem', textAlign: 'center', padding: '0.375rem 0.25rem' }} />
                              <button type="button" aria-label={`${T.optMax} +`} onClick={() => setQ(q + 1)} style={sb}>+</button>
                            </div>
                          </div>
                        )
                      })()}
                      {(stayListing || g.kind === 'extra_guests') && (
                        <label style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text)', cursor: 'pointer' }}>
                          <input type="checkbox" checked={!!o.perNight} style={{ accentColor: 'var(--db-gold)' }}
                            onChange={(e) => updateOptionAt(g.id, i, { perNight: e.target.checked })} />{T.perNight}
                        </label>
                      )}
                      {g.kind === 'tables' && (() => {
                        // A table seats a range ("9 to 12"). One number is
                        // still fine: leave "from" empty.
                        const num = (v: string) => { const n = parseInt(v.replace(/[^0-9]/g, ''), 10); return n > 0 ? Math.min(100, n) : null }
                        const max = o.peopleMax ?? o.peopleIncluded ?? null
                        const box: React.CSSProperties = { ...inputStyle, width: '3.5rem', textAlign: 'center', padding: '0.375rem 0.25rem' }
                        const word: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text-muted)' }
                        return (
                          <>
                            <div>
                              <label style={miniLabel}>{T.peopleRange}</label>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                <span style={word}>{T.peopleFrom}</span>
                                <input inputMode="numeric" aria-label={`${T.peopleRange} ${T.peopleFrom}`} style={box} value={o.peopleMin ?? ''} onChange={(e) => updateOptionAt(g.id, i, { peopleMin: num(e.target.value) })} />
                                <span style={word}>{T.peopleTo}</span>
                                <input inputMode="numeric" aria-label={`${T.peopleRange} ${T.peopleTo}`} style={box} value={max ?? ''} onChange={(e) => { const n = num(e.target.value); updateOptionAt(g.id, i, { peopleMax: n, peopleIncluded: n }) }} />
                              </div>
                            </div>
                            <label style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text)', cursor: 'pointer', minHeight: '2rem' }}>
                              <input type="checkbox" checked={!!o.minimumSpend} style={{ accentColor: 'var(--db-gold)' }}
                                onChange={(e) => updateOptionAt(g.id, i, { minimumSpend: e.target.checked })} />{T.minimumSpend}
                            </label>
                          </>
                        )
                      })()}
                      {(g.kind === 'tables' || g.kind === 'tickets') && (() => {
                        const num = (v: string) => { const t = v.replace(/[^0-9]/g, ''); return t === '' ? null : Math.min(100000, parseInt(t, 10)) }
                        const box: React.CSSProperties = { ...inputStyle, width: '5rem', textAlign: 'center', padding: '0.375rem 0.25rem' }
                        return (
                          <>
                            <div>
                              <label style={miniLabel}>{T.stock}</label>
                              <input inputMode="numeric" aria-label={T.stock} placeholder={T.stockPh} style={box} value={o.stockPerNight ?? ''} onChange={(e) => { const n = num(e.target.value); updateOptionAt(g.id, i, { stockPerNight: n, ...(n === null ? { soldOutside: null } : {}) }) }} />
                            </div>
                            {o.stockPerNight != null && isOneTime && (
                              <div>
                                <label style={miniLabel}>{T.soldOutside}</label>
                                <input inputMode="numeric" aria-label={T.soldOutside} placeholder="0" style={box} value={o.soldOutside ?? ''} onChange={(e) => updateOptionAt(g.id, i, { soldOutside: num(e.target.value) })} />
                              </div>
                            )}
                          </>
                        )
                      })()}
                      {/* On sale / Sold out / Hidden: one choice, always in view
                          (Jordan, Dec 10: Seven had to delete a sold-out ticket). */}
                      {(() => {
                        const state = o.soldOut ? 'sold' : o.active === false ? 'hidden' : 'sale'
                        const set = (v: string) => updateOptionAt(g.id, i, v === 'sold' ? { soldOut: true, active: false } : v === 'hidden' ? { soldOut: false, active: false } : { soldOut: false, active: true })
                        const items: [string, string][] = [['sale', T.optOnSale], ['sold', T.optSoldOut], ['hidden', T.optHidden]]
                        return (
                          <div style={{ marginLeft: 'auto' }}>
                            <label style={miniLabel}>{T.optState}</label>
                            <div role="radiogroup" aria-label={T.optState} style={{ display: 'inline-flex', padding: '2px', borderRadius: '0.5rem', border: '1px solid var(--db-border)', gap: '2px' }}>
                              {items.map(([v, l]) => (
                                <button key={v} type="button" role="radio" aria-checked={state === v} onClick={() => set(v)}
                                  style={{ minHeight: '1.875rem', padding: '0 0.7rem', borderRadius: '0.375rem', border: 'none', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '0.75rem',
                                    background: state === v ? (v === 'sale' ? 'var(--db-gold)' : 'var(--db-border-gold)') : 'transparent',
                                    color: state === v ? (v === 'sale' ? '#1a1408' : 'var(--db-text)') : 'var(--db-text-muted)' }}>{l}</button>
                              ))}
                            </div>
                          </div>
                        )
                      })()}
                      {kind === 'extras' && (() => {
                        const v = toDateTimeInputs(o.availableUntil)
                        const val = v.date ? `${v.date}T${v.time || '00:00'}` : ''
                        return (
                          <div style={{ flex: '1 1 12rem' }}>
                            <label style={miniLabel} title={T.availableUntilHint}>{T.availableUntil}</label>
                            <input style={inputStyle} type="datetime-local" value={val}
                              onChange={(e) => updateOptionAt(g.id, i, { availableUntil: e.target.value ? (new Date(e.target.value) as unknown as Option['availableUntil']) : null })} />
                          </div>
                        )
                      })()}
                    </div>
                    <OptionExtras o={o} kind={g.kind} locale={locale} experienceId={experience?.id} siblings={siblings} planUrl={form.tablePlanUrl} onWebsite={isOneTime && !!form.webCheckout} onChange={(patch) => updateOptionAt(g.id, i, patch)} />
                    {/* Photos are the exception, not the rule (room types yes, drink
                        packages no) — keep them folded until asked for. */}
                    {(o.img || (o.gallery?.length ?? 0) > 0 || photoOpen[optKey]) ? (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 10rem), 1fr))', gap: '0.75rem', marginTop: '0.5rem' }}>
                        <div>
                          <label style={{ ...labelStyle, fontSize: '0.6875rem' }}>{T.photo}</label>
                          <PhotoUpload uid={uploadUid} label={T.photo} fieldName={`option_${optKey}_hero`} existingUrl={o.img || ''} onUploaded={(url) => updateOptionAt(g.id, i, { img: url })} />
                        </div>
                        <div>
                          <label style={{ ...labelStyle, fontSize: '0.6875rem' }}>{T.morePhotos}</label>
                          <GalleryUpload uid={uploadUid} value={o.gallery || []} onChange={(urls) => updateOptionAt(g.id, i, { gallery: urls })} />
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => setPhotoOpen((prev) => ({ ...prev, [optKey]: true }))}
                        style={{ marginTop: '0.5rem', background: 'transparent', border: 'none', color: 'var(--db-text-faint)', fontSize: '0.75rem', fontFamily: 'var(--font-sans)', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>
                        {T.addPhoto}
                      </button>
                    )}
                  </div>
                )})}
                {g.options.length > 1 && <p style={{ ...hintStyle, margin: '0 0 0.5rem' }}>{T.sortNote}</p>}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginTop: '0.25rem' }}>
                  {kind === 'extras' && (EXTRAS_SUGGESTIONS[form.category || ''] || []).filter((sg) => !g.options.some((o) => o.name.trim().toLowerCase() === sg[locale].toLowerCase())).length > 0 && (
                    <div style={{ margin: '0 0 0.75rem' }}>
                      <p style={{ ...hintStyle, margin: '0 0 0.375rem' }}>{T.suggTitle}</p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                        {(EXTRAS_SUGGESTIONS[form.category || ''] || []).filter((sg) => !g.options.some((o) => o.name.trim().toLowerCase() === sg[locale].toLowerCase())).map((sg) => (
                          <button key={sg.en} onClick={() => addNamedOption(g.id, sg[locale])}
                            style={{ padding: '0.3rem 0.7rem', borderRadius: '999px', border: '1px dashed var(--db-border-gold)', background: 'transparent', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', cursor: 'pointer' }}>
                            + {sg[locale]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <button onClick={() => addOption(g.id)} style={{ background: 'transparent', border: 'none', color: 'var(--db-gold)', fontSize: '0.75rem', fontFamily: 'var(--font-sans)', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>{kind === 'choice' ? T.addOptChoice : T.addOptExtras}</button>
                  <button onClick={() => removeGroup(g.id)} style={{ background: 'transparent', border: 'none', color: 'var(--db-alert)', fontSize: '0.6875rem', fontFamily: 'var(--font-sans)', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>{T.remove}</button>
                </div>

                {/* Live guest mini-preview — shows exactly how the app renders
                    this set, which teaches the choice/extras model wordlessly. */}
                <div style={{ background: APP_PREV.sheet, borderRadius: '0.625rem', padding: '0.875rem 1rem', marginTop: '0.875rem' }}>
                  <div style={{ color: APP_PREV.gold, fontFamily: 'var(--font-sans)', fontSize: '0.5625rem', letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: '0.5rem' }}>{T.ao_prev}</div>
                  <div style={{ color: APP_PREV.cream, fontFamily: 'var(--font-serif)', fontSize: '0.9375rem', fontWeight: 600 }}>{g.name || '…'}</div>
                  <div style={{ color: APP_PREV.dim, fontFamily: 'var(--font-sans)', fontSize: '0.625rem', margin: '0.125rem 0 0.5rem' }}>{kind === 'choice' ? T.ao_prev_pickone : T.ao_prev_optional}</div>
                  {g.options.every((o) => !o.name) ? (
                    <div style={{ color: APP_PREV.dim, fontSize: '0.6875rem', fontFamily: 'var(--font-sans)', fontStyle: 'italic' }}>{T.ao_prev_empty}</div>
                  ) : g.options.filter((o) => o.name && (o.active !== false || o.soldOut)).map((o, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', padding: '0.4375rem 0', borderTop: i > 0 ? `1px solid ${APP_PREV.line}` : 'none' }}>
                      <span style={{ color: APP_PREV.cream, fontFamily: 'var(--font-sans)', fontSize: '0.75rem' }}>
                        <span style={{ color: APP_PREV.gold, marginRight: '0.5rem' }}>{kind === 'choice' ? (i === 0 ? '●' : '○') : '＋'}</span>
                        <span style={o.soldOut ? { opacity: 0.5 } : undefined}>{o.name}</span>
                        {o.soldOut && <span style={{ marginLeft: '0.5rem', color: APP_PREV.dim, fontSize: '0.625rem', letterSpacing: '0.06em', textTransform: 'uppercase' }}>{T.optSoldOut}</span>}
                      </span>
                      <span style={{ color: APP_PREV.gold, fontFamily: 'var(--font-sans)', fontSize: '0.6875rem', whiteSpace: 'nowrap' }}>
                        {(o.occupancyPrices?.length ?? 0) > 0 && guestPricesAllowed(g)
                          ? `${[...o.occupancyPrices!].sort((a, b) => a.guests - b.guests).slice(0, 4).map((r) => `${r.guests} ${T.optPers(r.guests)} ${priceFromOptions ? '' : '+ '}${fmt(r.price)}`).join(' · ')} XOF${o.perNight ? (locale === 'fr' ? ' / nuit' : ' / night') : ''}`
                          : o.price ? `${priceFromOptions ? '' : '+ '}${fmt(o.price)} XOF${o.perNight ? (locale === 'fr' ? ' / nuit' : ' / night') : ''}` : (kind === 'choice' ? T.ao_included : T.ao_free)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )})}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button onClick={() => addGroupNamed('choice', '')} style={addSetBtn}>{T.addChoiceSet}</button>
              <button onClick={() => addGroupNamed('extras', '')} style={addSetBtn}>{T.addExtrasSet}</button>
              <button onClick={() => addPreset('tickets')} style={addSetBtn}>{T.presetTickets}</button>
              <button onClick={() => addPreset('tables')} style={addSetBtn}>{T.presetTables}</button>
              {stayListing && <button onClick={() => addPreset('extra_guests')} style={addSetBtn}>{T.presetExtraGuests}</button>}
            </div>
          </>
        )}
      </div>
    </>
  )

  // ─── Guest-card preview — matched to the real app listing screen (navy
  // sheet, gold pin eyebrow, serif cream title, provider chip, FROM bar). ───
  const stepPreview = <>
    <ListingPreview exp={form} companyName={companyName} locale={locale} />
    <ListingFrench form={form} groups={groups} locale={locale} onChange={(key, value, by) => { setForm((f) => frenchForm(f, key, value, by)); setGroups((g) => frenchGroups(g, key, value, by)) }} />
  </>

  const stepBodies = [stepIdentity, stepPricing, stepParty, stepWhenWhere, stepPhotos, stepAddons, stepBooking, stepPreview]
  const isLast = step === T.steps.length - 1
  // Each step gates only on ITS OWN required fields.
  const stepValid = (i: number) =>
    i === 0 ? !!form.title && !!form.category && !!form.city
    : i === 1 ? (!isPaid || !!form.price || priceFromOptions)
    : true
  const canNext = stepValid(step)

  return (
    <div data-lenis-prevent style={{ position: 'fixed', inset: 0, background: 'var(--db-overlay)', zIndex: 200, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 'clamp(8px, 2vw, 20px)' }}>
      <div role="dialog" aria-modal="true" aria-label={experience ? T.editTitle : T.newTitle} style={{ background: 'var(--db-bg-modal)', border: '1px solid var(--db-border-subtle)', borderRadius: '0.75rem', width: '100%', maxWidth: '46rem', maxHeight: 'calc(100dvh - 16px)', height: 'auto', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Fixed header — title, close and progress NEVER scroll away (on a
          phone the editor is full-screen; a scrolled-away × means trapped). */}
      <div style={{ flexShrink: 0, padding: 'clamp(1rem, 3vw, 1.5rem) clamp(1.25rem, 4vw, 2rem) 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
          <div>
            <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--db-text)', fontSize: '1.25rem', fontWeight: 500, margin: '0 0 0.25rem', letterSpacing: '0.06em' }}>
              {experience ? T.editTitle : T.newTitle}
            </h2>
            <p style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text-faint)', margin: 0 }}>
              {view === 'summary' ? T.summaryTitle : <>{T.stepOf(step + 1, T.steps.length)} · {T.steps[step].title} — {T.steps[step].sub}</>}
            </p>
          </div>
          <button onClick={onClose} aria-label={locale === 'fr' ? 'Fermer' : 'Close'} style={{ background: 'transparent', border: '1px solid var(--db-border-subtle)', borderRadius: '10px', color: 'var(--db-text-faint)', fontSize: '1.25rem', cursor: 'pointer', lineHeight: 1, width: '40px', height: '40px', flexShrink: 0 }}>×</button>
        </div>
        {view === 'steps' && (
          <div style={{ display: 'flex', gap: '6px', paddingBottom: '0.875rem' }}>
            {T.steps.map((st, i) => (
              <button key={st.title} onClick={() => (i === 0 || canSave) && setStep(i)} title={st.title} aria-label={st.title}
                style={{ flex: 1, height: '14px', border: 'none', padding: '5px 0', cursor: 'pointer', background: 'transparent' }}>
                <span style={{ display: 'block', height: '3px', borderRadius: '2px', background: i === step ? 'var(--db-gold)' : i < step ? 'rgba(190,154,86,0.45)' : 'var(--db-border-subtle)' }} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div data-lenis-prevent style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0.25rem clamp(1.25rem, 4vw, 2rem) 1rem', WebkitOverflowScrolling: 'touch' }}>

        {needsReview.length > 0 && step === 0 && (
          <div style={{ background: 'rgba(224,112,112,0.08)', border: '1px solid rgba(224,112,112,0.3)', borderRadius: '0.375rem', padding: '0.75rem 1rem', marginBottom: '1.25rem' }}>
            <p style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-alert)', margin: 0 }}>
              {T.migrated} {needsReview.map((n) => n === 'cancellationTier' ? T.nr_cancel : n === 'photos' ? T.nr_photos : n === 'coords' ? T.nr_coords : n).join(', ')}.
            </p>
          </div>
        )}

        {view === 'summary' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {T.steps.map((st, i) => {
              const summary =
                i === 0 ? [form.title, form.mainCategory ? categoryLabel(form.mainCategory, form.subcategory, locale === 'fr' ? 'fr' : 'en') : form.category, form.city].filter(Boolean).join(' · ')
                : i === 1 ? (isPaid ? `${fmt(form.price || 0)} XOF` : T.payFree)
                : i === 2 ? `${form.minGuests}–${form.maxGuests} · ${T.ageLimit} : ${form.minAge ? `${form.minAge}+` : T.ageNone}`.replace(' :', locale === 'fr' ? ' :' : ':')
                : i === 3 ? [form.location, isOneTime ? T.oneOff : isStay ? `${form.checkInTime || '15:00'} → ${form.checkOutTime || '11:00'}` : `${(form.schedule?.hours?.same.open) || '09:00'} → ${(form.schedule?.hours?.same.close) || '18:00'}`].filter(Boolean).join(' · ')
                : i === 4 ? `${form.img ? '📷 ' : ''}${(form.gallery?.length || 0) + (form.img ? 1 : 0)} photo(s)`
                : i === 5 ? `${groups.length} ${T.addons.toLowerCase()}`
                : i === 6 ? `${form.confirmationType === 'instant' ? T.instant : T.approve} · ${T.tierLabels[form.cancellationPolicy?.tier || 'moderate']}`
                : T.steps[7].sub
              return (
                <button key={st.title} onClick={() => { setStep(i); setView('steps') }}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.875rem', textAlign: 'left', padding: '0.875rem 1rem', borderRadius: '0.5rem', border: '1px solid var(--db-border-subtle)', background: 'var(--db-bg-card)', cursor: 'pointer' }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--db-text)' }}>{st.title}</span>
                    <span style={{ display: 'block', fontFamily: 'var(--font-sans)', fontSize: '0.6875rem', color: 'var(--db-text-ghost)', marginTop: '0.125rem', textTransform: 'capitalize', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{summary || '—'}</span>
                  </span>
                  <span style={{ color: 'var(--db-gold)', flexShrink: 0 }}>›</span>
                </button>
              )
            })}
          </div>
        ) : stepBodies[step]}
      </div>

      {/* Footer: ALWAYS visible (Airbnb-style fixed band) — navigation must
          never scroll away on a long step. */}
      <div style={{ flexShrink: 0, borderTop: '1px solid var(--db-border-subtle)', padding: '0.875rem clamp(1.25rem, 4vw, 2rem)', background: 'var(--db-bg-modal)' }}>
        {isLast && !canPublish && canSave && (
          <p style={{ fontSize: '0.75rem', color: 'var(--db-text-faint)', fontFamily: 'var(--font-sans)', margin: '0 0 0.625rem', textAlign: 'right' }}>
            {T.toPublish} {publishBlockers.join(', ')}
          </p>
        )}
        {view === 'steps' && missingBasics.length > 0 && (
          <p style={{ fontSize: '0.75rem', color: 'var(--db-text-faint)', fontFamily: 'var(--font-sans)', margin: '0 0 0.625rem', textAlign: 'right' }}>
            {T.toContinue} {missingBasics.join(', ')}
          </p>
        )}
        {saveError && <p role="alert" style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem', lineHeight: 1.5, color: 'var(--db-alert)', fontFamily: 'var(--font-sans)' }}>{saveError}</p>}
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
            {/* Jordan: Back must step backward, not dump you at the summary —
                only the first step's Back leaves the wizard. */}
            {view === 'steps' && (experience || step > 0) && (
              <button onClick={() => (step > 0 ? setStep(step - 1) : setView('summary'))} style={{ padding: '10px 20px', background: 'transparent', border: '1px solid var(--db-border-subtle)', borderRadius: '0.25rem', color: 'var(--db-text-muted)', fontSize: '0.875rem', fontFamily: 'var(--font-sans)', cursor: 'pointer' }}>{T.back}</button>
            )}
            {/* Airbnb-style reassurance: nothing here is a commitment. */}
            <span style={{ fontSize: '0.6875rem', color: 'var(--db-text-ghost)', fontFamily: 'var(--font-sans)' }}>{T.changeLater}</span>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            {experience?.status === 'published' && (
              <button onClick={() => handleSave('unpublish')} disabled={saving}
                style={{ padding: '10px 16px', background: 'transparent', border: '1px solid rgba(224,112,112,0.4)', borderRadius: '0.25rem', color: 'var(--db-alert)', fontSize: '0.875rem', fontFamily: 'var(--font-sans)', cursor: 'pointer' }}>
                {T.unpublish}
              </button>
            )}
            <button onClick={() => handleSave('draft')} disabled={!canSave || saving} style={{ padding: '10px 20px', background: 'transparent', border: '1px solid var(--db-border-gold)', borderRadius: '0.25rem', color: canSave ? 'var(--db-text)' : 'var(--db-text-ghost)', fontSize: '0.875rem', fontFamily: 'var(--font-sans)', cursor: canSave ? 'pointer' : 'not-allowed' }}>
              {saving ? T.saving : T.saveDraft}
            </button>
            {/* Wizard walks Next→…→Publish. Edit mode gets Next too (Jordan:
                "should be able to hit next instead of always hitting back") —
                the save button stays alongside so a one-field edit can save
                from any step. */}
            {view === 'steps' && !isLast && (
              <button onClick={() => canNext && setStep(step + 1)} disabled={!canNext} style={{ padding: '10px 24px', background: canNext ? 'var(--db-gold-deep)' : 'var(--db-bg-card)', border: 'none', borderRadius: '0.25rem', color: canNext ? '#ebe8db' : 'var(--db-text-ghost)', fontSize: '0.875rem', fontFamily: 'var(--font-sans)', cursor: canNext ? 'pointer' : 'not-allowed' }}>
                {T.next}
              </button>
            )}
            {(experience || view !== 'steps' || isLast) && (
              <button onClick={() => handleSave('publish')} disabled={!canPublish || saving} title={canPublish ? '' : publishBlockers.join(', ')} style={{ padding: '10px 24px', background: canPublish ? 'var(--db-gold-deep)' : 'var(--db-bg-card)', border: 'none', borderRadius: '0.25rem', color: canPublish ? '#ebe8db' : 'var(--db-text-ghost)', fontSize: '0.875rem', fontFamily: 'var(--font-sans)', cursor: canPublish ? 'pointer' : 'not-allowed' }}>
                {saving ? T.saving : experience?.status === 'published' ? T.keepLive : T.publish}
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
  )
}
