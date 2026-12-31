// The sentences our routes answer with, in French, for the partner side of
// the site. An answer that is not here is shown as it came.
const FR: Record<string, string> = {
  unauthorized: 'Votre session a expiré. Reconnectez-vous.',
  'bad request': 'Cela n’a pas fonctionné. Réessayez.',
  'bad business': 'Cet établissement n’existe plus.',
  'not found': 'Introuvable.',
  'That did not work. Please try again.': 'Cela n’a pas fonctionné. Réessayez.',
  'That did not work.': 'Cela n’a pas fonctionné.',
  'That did not send. Please try again.': 'L’envoi a échoué. Réessayez.',
  'Nothing to save.': 'Rien à enregistrer.',
  'Not this business.': 'Ce n’est pas cet établissement.',
  'Only Palmera can change this.': 'Seule Palmera peut modifier ceci.',
  'Only Palmera can do this.': 'Seule Palmera peut faire ceci.',
  'Only the owner or an Admin can invite an Admin.': 'Seul le propriétaire ou un Admin peut inviter un Admin.',
  'Only the owner, Admins and Managers see this.': 'Réservé au propriétaire, aux Admins et aux Managers.',
  'Palmera has switched AI access off for this business.': 'Palmera a désactivé l’accès IA pour cet établissement.',
  'The owner or an Admin of the business connects its Claude.': 'Le propriétaire ou un Admin de l’établissement connecte son Claude.',
  'This business is not yours to manage.': 'Vous ne gérez pas cet établissement.',
  'This business is not yours to see.': 'Vous n’avez pas accès à cet établissement.',
  'You cannot manage this team.': 'Vous ne pouvez pas gérer cette équipe.',
  'This person is already on the team.': 'Cette personne fait déjà partie de l’équipe.',
  'That email is not valid.': 'Cette adresse e-mail n’est pas valide.',
  'That business no longer exists.': 'Cet établissement n’existe plus.',
  'One of the numbers is not valid. Use the country code, like +221 77 123 45 67.': 'Un des numéros n’est pas valide. Ajoutez l’indicatif, par exemple +221 77 123 45 67.',
  'The same number is there twice.': 'Le même numéro apparaît deux fois.',
  'The Message line must be one of the numbers.': 'Le numéro des messages doit être l’un des numéros.',
  'Tell us what went wrong, in a few words.': 'Dites-nous en quelques mots ce qui ne va pas.',
  'That is a lot of reports in one hour. Please try again later.': 'Beaucoup de signalements en une heure. Réessayez plus tard.',
  'The screenshot could not be read. Try another one.': 'La capture n’a pas pu être lue. Essayez-en une autre.',
  'The screenshot is too large.': 'La capture est trop lourde.',
  'Translation is not set up yet.': 'La traduction n’est pas encore disponible.',
  'Nothing to translate.': 'Rien à traduire.',
  'That text is too long to translate.': 'Ce texte est trop long pour être traduit.',
  'This text could not be translated.': 'Ce texte n’a pas pu être traduit.',
  'Too many translations at once. Try again in a minute.': 'Trop de traductions à la fois. Réessayez dans une minute.',
  'This link is not valid.': 'Ce lien n’est pas valide.',
  'This link is no longer active. Ask Palmera for a new one.': 'Ce lien n’est plus actif. Demandez-en un nouveau à Palmera.',
  'This link has expired. Ask Palmera for a new one.': 'Ce lien a expiré. Demandez-en un nouveau à Palmera.',
  'This link has expired. Ask the assistant for a new one.': 'Ce lien a expiré. Demandez-en un nouveau à l’assistant.',
  'Only JPEG, PNG or WebP photos can be added.': 'Seules les photos JPEG, PNG ou WebP sont acceptées.',
  'Only JPEG, PNG or WebP photos and PDF files can be added.': 'Seuls les photos JPEG, PNG ou WebP et les PDF sont acceptés.',
  'That photo is too large. Try a smaller one.': 'Cette photo est trop lourde. Essayez-en une plus légère.',
  'That file is too large (4 MB at most).': 'Ce fichier est trop lourd (4 Mo maximum).',
  'Add at least your WhatsApp number or one thing you offer before sending.': 'Ajoutez au moins votre numéro WhatsApp ou une offre avant d’envoyer.',
  'This page could not load. Check your connection and open the link again.': 'La page n’a pas pu s’ouvrir. Vérifiez votre connexion et rouvrez le lien.',
  'Scheduled and per-event messages are not live yet: they need the next app server update.': 'Les messages programmés ou liés à un événement ne sont pas encore disponibles.',
  'a push needs a title and a message': 'Il faut un titre et un message.',
  'nobody matches this audience': 'Personne ne correspond à ce choix.',
  'choose the event whose guests get the message': 'Choisissez l’événement dont les clients recevront le message.',
}
const PATTERNS: [RegExp, string][] = [
  [/^You can add up to (\d+) photos\. Remove one to add another\.$/, 'Vous pouvez ajouter jusqu’à $1 photos. Retirez-en une pour en ajouter une autre.'],
  [/^This link already holds (\d+) files\. Ask the assistant for a new one\.$/, 'Ce lien contient déjà $1 fichiers. Demandez-en un nouveau à l’assistant.'],
  [/^A business can send (\d+) messages a week\. The next one opens (\d{4})-(\d\d)-(\d\d)\.$/, 'Un établissement peut envoyer $1 messages par semaine. Le prochain sera possible le $4/$3/$2.'],
  [/^(\d+) connections at most\. Disconnect one first\.$/, '$1 connexions au maximum. Déconnectez-en une d’abord.'],
  [/^(\d+) numbers at most\.$/, '$1 numéros au maximum.'],
]

export function errorFr(message: string): string {
  if (FR[message]) return FR[message]
  for (const [re, fr] of PATTERNS) if (re.test(message)) return message.replace(re, fr)
  return message
}

/** In the browser: the message in the reader's language. Admin stays English. */
export function shownError(message: string): string {
  if (typeof document === 'undefined' || window.location.pathname.startsWith('/admin')) return message
  return /(?:^|; )locale=en/.test(document.cookie) ? message : errorFr(message)
}
