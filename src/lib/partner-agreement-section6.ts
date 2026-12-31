// Section 6 of the Partnership Agreement since v2.2 (Dec 2026): the commission
// rate as confirmed in writing, and 6A, payment collection on the Provider's
// behalf. Copied word for word from the text already on partners' own copies.
// Never hand-edit the legal text: a new wording is a new version.
import type { AgreementLocale, AgreementSection } from './partner-agreement'

export const SECTION_6: Record<AgreementLocale, AgreementSection> = {
  "en": {
    "heading": "6. PAYMENTS, COMMISSION, PAYOUTS & PAYMENT COLLECTION",
    "blocks": [
      {
        "kind": "p",
        "text": "Where Palmera processes transactions on behalf of the Provider, Palmera shall collect payment from the customer and facilitate settlement to the Provider."
      },
      {
        "kind": "p",
        "text": "The Provider agrees to pay Palmera a commission on the transaction value of eligible transactions processed through the Platform. The commission rate is the rate confirmed to the Provider in writing for its business and, where applicable, for each Experience (VAT on the commission included where applicable). At the date of this Agreement, Palmera's commission rates range from five percent (5%) to twelve percent (12%); the rate may change in accordance with the following paragraph."
      },
      {
        "kind": "p",
        "text": "Palmera may review the commercial terms of this Agreement with the Provider. Any modification to the commission rate shall be communicated in writing with reasonable prior notice and implemented in accordance with applicable law and the terms agreed between the parties."
      },
      {
        "kind": "p",
        "text": "Nothing in this Agreement prevents Palmera from entering into different commercial arrangements with other Providers or negotiating separate written commercial terms with an individual Provider."
      },
      {
        "kind": "p",
        "text": "Customer payments are held by Palmera until the free-cancellation period of the booking ends. Palmera then sends the Provider its payout within seven (7) business days, subject to:"
      },
      {
        "kind": "ul",
        "items": [
          "completed settlement;",
          "fraud prevention;",
          "payment processor requirements;",
          "applicable law;",
          "pending investigations;",
          "operational requirements."
        ]
      },
      {
        "kind": "p",
        "text": "Palmera will notify the Provider in advance of any change to this payout timeline."
      },
      {
        "kind": "p",
        "text": "6A. Payment collection on the Provider's behalf"
      },
      {
        "kind": "ul",
        "items": [
          "Notwithstanding Section 1.2, the Provider appoints Palmera as its limited payment collection agent, solely to receive customer payments for the Provider's Experiences on the Provider's behalf. This is the only agency relationship between the parties.",
          "The Provider is the seller of each Experience. Customer payments belong to the Provider from the moment Palmera receives them, minus Palmera's commission.",
          "Palmera's only revenue from a booking is its commission at the rate set out in this Section 6. Funds held for the Provider are not Palmera's revenue.",
          "A customer's payment to Palmera counts as payment to the Provider. The customer owes the Provider nothing more for that booking.",
          "Palmera may hold customer payments with its payment providers (such as PawaPay or Stripe) or in its accounts until payout under this Section 6, and pays the Provider from those funds."
        ]
      }
    ]
  },
  "fr": {
    "heading": "6. PAIEMENTS, COMMISSION, VERSEMENTS ET ENCAISSEMENT",
    "blocks": [
      {
        "kind": "p",
        "text": "Lorsque Palmera traite les transactions pour le compte du Partenaire, Palmera encaisse les paiements des clients et procède au versement des fonds dus au Partenaire conformément aux dispositions de la présente Convention."
      },
      {
        "kind": "p",
        "text": "Le Partenaire accepte de verser à Palmera une commission sur la valeur des transactions éligibles effectuées par l’intermédiaire de la Plateforme. Le taux de commission est celui confirmé par écrit au Partenaire pour son activité et, le cas échéant, pour chaque Expérience (TVA sur la commission incluse le cas échéant). À la date de la présente Convention, les taux de commission de Palmera vont de cinq pour cent (5 %) à douze pour cent (12 %) ; le taux peut évoluer conformément au paragraphe suivant."
      },
      {
        "kind": "p",
        "text": "Palmera pourra réexaminer les conditions commerciales applicables au Partenaire. Toute modification du taux de commission sera communiquée par écrit avec un préavis raisonnable et mise en œuvre conformément aux lois applicables ainsi qu’aux conditions convenues entre les Parties."
      },
      {
        "kind": "p",
        "text": "Aucune disposition de la présente Convention n’empêche Palmera de conclure avec d’autres Partenaires des accords commerciaux prévoyant des conditions financières différentes ou de négocier des conditions particulières avec un Partenaire donné."
      },
      {
        "kind": "p",
        "text": "Les paiements des clients sont conservés par Palmera jusqu’à la fin de la période d’annulation gratuite de la réservation. Palmera verse ensuite au Partenaire les sommes qui lui sont dues dans un délai de sept (7) jours ouvrés, sous réserve notamment :"
      },
      {
        "kind": "ul",
        "items": [
          "de la bonne réception des fonds ;",
          "des procédures de prévention de la fraude ;",
          "des exigences des prestataires de paiement ;",
          "des lois applicables ;",
          "de toute enquête en cours ;",
          "des exigences opérationnelles raisonnables de Palmera."
        ]
      },
      {
        "kind": "p",
        "text": "Palmera informera le Partenaire à l’avance de toute modification de ce délai de versement."
      },
      {
        "kind": "p",
        "text": "6A. Encaissement pour le compte du Partenaire"
      },
      {
        "kind": "ul",
        "items": [
          "Par dérogation à l’article 1.2, le Partenaire mandate Palmera comme son agent d’encaissement limité, uniquement pour recevoir en son nom les paiements des clients pour ses Expériences. Il s’agit de la seule relation de mandat entre les Parties.",
          "Le Partenaire est le vendeur de chaque Expérience. Les paiements des clients appartiennent au Partenaire dès leur réception par Palmera, déduction faite de la commission de Palmera.",
          "Le seul revenu de Palmera sur une réservation est sa commission au taux prévu au présent article 6. Les fonds détenus pour le Partenaire ne sont pas un revenu de Palmera.",
          "Le paiement d’un client à Palmera vaut paiement au Partenaire. Le client ne doit plus rien au Partenaire pour cette réservation.",
          "Palmera peut conserver les paiements des clients chez ses prestataires de paiement (comme PawaPay ou Stripe) ou sur ses comptes jusqu’au versement prévu au présent article 6, et paie le Partenaire à partir de ces fonds."
        ]
      }
    ]
  }
}
