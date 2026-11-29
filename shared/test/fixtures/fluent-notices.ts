// The first tester's four lead forms and their notice emails, as they
// really are: read from Fluent Forms 6.2.17 on her site and given by Eric
// on Nov 28, 2026. No visitor's answers are here: only the forms' own
// wording. The people in the tests are made up.
//
// Every notice, as one really arrived (read by Eric from the site's mail
// log for his test Relocation form of Nov 28, 2026):
//  - From her own address to her own address. The display name is the
//    business's name: the site's mail plugin (FluentSMTP) replaces the
//    form's own From name.
//  - Reply-To the visitor.
//  - Body, in order: an opening sentence; each answer as a line for the
//    question and a line for the answer (Fluent Forms' own table,
//    {all_data}); "Sent from:" and the page's address; then a footer line,
//    "© [business name]. Powered by FluentForm.", which is not an answer.
//  - A question left blank is missing altogether.
//  - The subject ends with (on "the page's title").
//  - Sent through the site's SMTP connection; it arrived in her Inbox.
//
// Two other forms exist on the site and are not lead forms: form 1
// "Contact Form Demo" and form 2 "Subscription Form". The live site has
// Honeypot Security on and Token Based Spam Protection off.

export type RealForm = {
  id: number
  /** The form's name in Fluent Forms: what the add-on sends as the form's name. */
  title: string
  /** How the notice's subject starts, before "from [name]". */
  subject: string
  opening: string
  /** Field name, and the question as the visitor sees it. In the form's order. */
  questions: Array<[field: string, label: string]>
}

const REPLY = 'Reply to this email to answer them directly.'
export const REAL_FORMS = {
  contact: {
    id: 3,
    title: 'Contact',
    subject: 'Website message',
    opening: `New website message from the website. ${REPLY}`,
    questions: [['full_name', 'Name'], ['email', 'Email'], ['phone', 'Phone'], ['interest', "I'm interested in"], ['message', 'Message']],
  },
  homeValue: {
    id: 4,
    title: 'Home value request',
    subject: 'Home value request',
    opening: `New home value request from the website. ${REPLY}`,
    questions: [['property_address', 'Property address'], ['full_name', 'Name'], ['email', 'Email'], ['phone', 'Phone'], ['timeline', 'When are you thinking of selling?'], ['message', 'Anything I should know about the home?']],
  },
  relocation: {
    id: 5,
    title: 'Relocation inquiry',
    subject: 'Relocation inquiry',
    opening: `New relocation inquiry from the website. ${REPLY}`,
    questions: [['full_name', 'Name'], ['email', 'Email'], ['phone', 'Phone'], ['moving_from', 'Where are you moving from?'], ['timeline', 'Rough timeline or start date'], ['message', 'Message']],
  },
  buyer: {
    id: 6,
    title: 'Buyer inquiry',
    subject: 'Buyer inquiry',
    opening: `New buyer inquiry from the website. ${REPLY}`,
    questions: [['full_name', 'Name'], ['email', 'Email'], ['phone', 'Phone'], ['price_range', 'Price range'], ['area', 'Where are you looking?'], ['message', 'What are you looking for?']],
  },
} satisfies Record<string, RealForm>

/** The choices each drop-down offers. */
export const REAL_CHOICES = {
  interest: ['Buying', 'Selling', 'Relocating', 'Something else'],
  timeline: ['In the next 3 months', 'In 3 to 6 months', 'In 6 to 12 months', 'Not sure yet'],
  area: ['Port Angeles', 'Sequim', 'Not sure yet'],
}

export const NOTICE_FROM_NAME = 'Amy Hempel Realty'
/** The footer the site's email template puts under every notice. Other sites have their own business name in it. */
export const noticeFooter = (business = 'Amy Hempel Realty') => `© ${business}. Powered by FluentForm.`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 'Relocation inquiry from Test Mover (on "Relocating to Sequim")' */
export const realSubject = (form: RealForm, fullName: string, pageTitle: string) => `${form.subject} from ${fullName} (on "${pageTitle}")`

/**
 * The notice's HTML body, built exactly as Fluent Forms builds it
 * (ShortCodeParser, "all_data"): one row for each question, then one for
 * its answer; a question left empty is left out; a line break in an answer
 * is a <br>. The footer follows, in the email template's own block.
 */
export function realNoticeHtml(form: RealForm, answers: Record<string, string>, pageUrl: string, business = 'Amy Hempel Realty'): string {
  let table = '<table class="ff_all_data" width="600" cellpadding="0" cellspacing="0"><tbody>'
  for (const [field, label] of form.questions) {
    const value = answers[field]
    if (value === undefined || value === '') continue
    table += `<tr class="field-label"><th style="padding: 6px 12px; background-color: #f8f8f8; text-align: left;"><strong>${esc(label)}</strong></th></tr><tr class="field-value"><td style="padding: 6px 12px 12px 12px;">${esc(value).replace(/\n/g, '<br />')}</td></tr>`
  }
  table += '</tbody></table>'
  return `<table><tr><td><p>${form.opening}</p>${table}<p>Sent from: ${pageUrl}</p></td></tr></table><table><tr><td><p>${esc(noticeFooter(business))}</p></td></tr></table>`
}

/** What the add-on sends for the same submission: each question in the form's own words. */
export const realAddonAnswers = (form: RealForm, answers: Record<string, string>) => form.questions.filter(([field]) => (answers[field] ?? '') !== '').map(([field, label]) => ({ label, value: answers[field]! }))
