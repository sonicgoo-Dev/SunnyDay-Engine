// Everything that belongs to one customer lives in the "ws" schema.
// Rule 1: every table here has workspace_id, and the database itself
// refuses to show a row to any other workspace (the policy is added in the
// migration, and shared/test/wall.test.ts fails if a table lacks it).
import { bigint, boolean, date, foreignKey, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { workspace } from './core.js'

export const wsSchema = pgSchema('ws')

/** The column every "ws" table starts with. */
export const workspaceId = () => uuid('workspace_id').notNull().references(() => workspace.id, { onDelete: 'cascade' })

/** A workspace's own settings, one row per name. The first table behind the wall. */
export const setting = wsSchema.table(
  'setting',
  {
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    value: text('value').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.name] })],
)

export const MAILBOX_KINDS = ['gmail', 'imap'] as const
export type MailboxKind = (typeof MAILBOX_KINDS)[number]
/** main = the one mailbox mail goes out from (rule 3). read_only = only ever read. */
export const MAILBOX_ROLES = ['main', 'read_only'] as const
export type MailboxRole = (typeof MAILBOX_ROLES)[number]
export const MAILBOX_STATUSES = ['connected', 'needs_reconnect'] as const
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number]

/** A mailbox an agent has connected. The way in (sealed) is unreadable without the key in the host's settings. */
export const mailbox = wsSchema.table(
  'mailbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    kind: text('kind', { enum: MAILBOX_KINDS }).notNull(),
    role: text('role', { enum: MAILBOX_ROLES }).notNull(),
    address: text('address').notNull(),
    sealed: text('sealed').notNull(),
    status: text('status', { enum: MAILBOX_STATUSES }).notNull().default('connected'),
    // Where reading got to, so the next read starts there.
    cursor: jsonb('cursor').$type<{ afterMs?: number; uidValidity?: string; lastUid?: number; /** The second mailbox's sent folder, numbered apart from its inbox. */ sent?: { uidValidity: string; lastUid: number } }>().notNull().default({}),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }),
    lastProblem: text('last_problem'),
    // Whether Google's "see your contacts" permission was given (Build 4). Mail reading never depends on it.
    canReadContacts: boolean('can_read_contacts').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('mailbox_one_per_address').on(t.workspaceId, t.address)],
)

export const MAIL_DIRECTIONS = ['in', 'out'] as const
export type MailDirection = (typeof MAIL_DIRECTIONS)[number]

/** What SunnyDay keeps of one message for now: who, when, the subject and a short excerpt. Never the whole message. */
export const mailMessage = wsSchema.table(
  'mail_message',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    mailboxId: uuid('mailbox_id').notNull().references(() => mailbox.id, { onDelete: 'cascade' }),
    providerId: text('provider_id').notNull(),
    threadId: text('thread_id'),
    direction: text('direction', { enum: MAIL_DIRECTIONS }).notNull(),
    fromName: text('from_name'),
    fromEmail: text('from_email'),
    toLine: text('to_line'),
    subject: text('subject'),
    excerpt: text('excerpt'),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
    // The message itself says it is a mailing (a newsletter, a notice). Build 5: such mail is never looked at as a lead.
    bulk: boolean('bulk').notNull().default(false),
    // Build 5: the Lead Spotter has been handed this message (or it never needed a look). Each message is handed over once.
    leadSeen: boolean('lead_seen').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('mail_message_once').on(t.mailboxId, t.providerId), index('mail_message_recent').on(t.workspaceId, t.sentAt)],
)

/** One row each time an AI agent is paid for. Millionths of a dollar, so small calls add up exactly. */
export const aiSpend = wsSchema.table(
  'ai_spend',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    agent: text('agent').notNull(),
    micros: bigint('micros', { mode: 'number' }).notNull(),
    spentAt: timestamp('spent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ai_spend_month').on(t.workspaceId, t.spentAt)],
)

// ---- Contacts (Build 3) ----------------------------------------------------

/** A household: the contacts linked into it share it, and family who are not contacts hang off it. */
export const household = wsSchema.table('household', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: workspaceId(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export type BuyerWants = {
  priceMin?: number | null | undefined
  priceMax?: number | null | undefined
  towns?: string | undefined
  mustHaves?: string | undefined
  dealBreakers?: string | undefined
  preApproved?: boolean | null | undefined
  lender?: string | undefined
  timeframe?: string | undefined
  relocatingFrom?: string | undefined
}
export type SellerWants = {
  property?: string | undefined
  why?: string | undefined
  when?: string | undefined
  whatMatters?: string | undefined
}

/**
 * One person: a client, a lead or a business contact. The private
 * nickname is NOT here; it lives in ws.nickname so that only the few
 * files allowed to read it can (a test holds that).
 */
export const contact = wsSchema.table(
  'contact',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    business: boolean('business').notNull().default(false),
    fullName: text('full_name').notNull(),
    goesBy: text('goes_by'),
    company: text('company'),
    businessRole: text('business_role'),
    buyerStage: text('buyer_stage'),
    sellerStage: text('seller_stage'),
    preferredWay: text('preferred_way'),
    bestTimes: text('best_times'),
    noText: boolean('no_text').notNull().default(false),
    noEmail: boolean('no_email').notNull().default(false),
    mailingAddress: text('mailing_address'),
    homeAddress: text('home_address'),
    birthday: date('birthday'),
    weddingAnniversary: date('wedding_anniversary'),
    homePurchaseDate: date('home_purchase_date'),
    clientSince: date('client_since'),
    personalNotes: text('personal_notes'),
    buyerWants: jsonb('buyer_wants').$type<BuyerWants>().notNull().default({}),
    sellerWants: jsonb('seller_wants').$type<SellerWants>().notNull().default({}),
    // Rule 6: how they found her, recorded at the moment they were added.
    foundBy: text('found_by'),
    foundByOther: text('found_by_other'),
    referredById: uuid('referred_by_id'),
    referredByName: text('referred_by_name'),
    foundRecordedAt: timestamp('found_recorded_at', { withTimezone: true }),
    householdId: uuid('household_id').references(() => household.id, { onDelete: 'set null' }),
    putAwayAt: timestamp('put_away_at', { withTimezone: true }),
    // Every word on the page except the nickname, rebuilt on each change, for search.
    searchText: text('search_text').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('contact_by_name').on(t.workspaceId, t.fullName),
    index('contact_by_household').on(t.householdId),
    foreignKey({ columns: [t.referredById], foreignColumns: [t.id], name: 'contact_referred_by_fk' }).onDelete('set null'),
  ],
)

/** The private nickname: for her memory only, never in anything a client could see. */
export const nickname = wsSchema.table('nickname', {
  contactId: uuid('contact_id')
    .primaryKey()
    .references(() => contact.id, { onDelete: 'cascade' }),
  workspaceId: workspaceId(),
  nickname: text('nickname').notNull(),
})

export const WAY_KINDS = ['phone', 'email'] as const
/** Each phone number and email address, with its label. Emails stored lowercased. */
export const contactWay = wsSchema.table(
  'contact_way',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contact.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: WAY_KINDS }).notNull(),
    value: text('value').notNull(),
    label: text('label').notNull().default('mobile'),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('contact_way_by_contact').on(t.contactId), index('contact_way_by_value').on(t.workspaceId, t.kind, t.value)],
)

/** Children and family who are not contacts themselves. */
export const familyMember = wsSchema.table(
  'family_member',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    relation: text('relation').notNull(),
    birthday: date('birthday'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('family_by_household').on(t.householdId)],
)

/** Her own fields, shared across all her contacts (decision 6). */
export const customField = wsSchema.table('custom_field', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: workspaceId(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const customValue = wsSchema.table(
  'custom_value',
  {
    workspaceId: workspaceId(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contact.id, { onDelete: 'cascade' }),
    fieldId: uuid('field_id')
      .notNull()
      .references(() => customField.id, { onDelete: 'cascade' }),
    value: text('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.contactId, t.fieldId] })],
)

export const STORY_KINDS = ['added', 'stage', 'note', 'found', 'household', 'put_away', 'brought_back', 'form'] as const
export type StoryKind = (typeof STORY_KINDS)[number]
export type StoryBody = { /** Build 6: the note these words were approved from. One story line per note per person. */ noteId?: string; text?: string; side?: 'buyer' | 'seller'; from?: string | null; to?: string; was?: string; withName?: string; via?: 'list_builder' | 'lead_capture'; /** Build 5, rule 6: where a captured lead came from, written at the moment of capture. */ source?: string }

/** The story: each thing that happened to this person, newest first. Emails are read from mail_message, not copied here. */
export const storyEvent = wsSchema.table(
  'story_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contact.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: STORY_KINDS }).notNull(),
    body: jsonb('body').$type<StoryBody>().notNull().default({}),
    byUserId: text('by_user_id'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('story_by_contact').on(t.contactId, t.at)],
)

// ---- List Builder (Build 4) ------------------------------------------------

export const LIST_RUN_STATUSES = ['reading', 'sorting', 'thinking', 'paused', 'ready'] as const
export type ListRunStatus = (typeof LIST_RUN_STATUSES)[number]
/** Where one mailbox's (or Google Contacts') reading has got to within a run. */
export type RunPart = { done: boolean; pageToken?: string; afterUid?: number; /** The second mailbox: its inbox is read, and its sent folder is next. */ inboxDone?: boolean; sentAfterUid?: number; problem?: string; /** How many times reading this part was given up on. It is picked up again by itself, three times at most. */ gaveUp?: number; /** Gmail: read only mail older than this, after its place in the list was lost. */ beforeMs?: number; /** Gmail: the oldest message read so far. */ oldestMs?: number }

/**
 * One year of mail she asked List Builder to read. Year 1 is the last 12
 * months; each later year is read only when she asks, and there is never a
 * sixth (decision 1, Eric, Nov 18, 2026).
 */
export const listRun = wsSchema.table(
  'list_run',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    year: integer('year').notNull(),
    fromAt: timestamp('from_at', { withTimezone: true }).notNull(),
    toAt: timestamp('to_at', { withTimezone: true }).notNull(),
    status: text('status', { enum: LIST_RUN_STATUSES }).notNull().default('reading'),
    // Why it is paused: the month's AI limit was reached, or the AI is not switched on yet.
    pausedWhy: text('paused_why', { enum: ['limit', 'not_ready'] }),
    // Keyed by mailbox id, plus "google" for Google Contacts.
    parts: jsonb('parts').$type<Record<string, RunPart>>().notNull().default({}),
    messagesRead: integer('messages_read').notNull().default(0),
    toLook: integer('to_look').notNull().default(0),
    looked: integer('looked').notNull().default(0),
    lastProblem: text('last_problem'),
    startedBy: text('started_by'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    readyAt: timestamp('ready_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('list_run_one_per_year').on(t.workspaceId, t.year)],
)

/**
 * The top lines of one message read for a run: who, when, the subject and a
 * short excerpt. Never the message text. A working table: rows for
 * automated senders go when sorting ends, the rest when the year is
 * finished. On Yes, that person's rows are copied to mail_message.
 */
export const listMail = wsSchema.table(
  'list_mail',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    runId: uuid('run_id')
      .notNull()
      .references(() => listRun.id, { onDelete: 'cascade' }),
    mailboxId: uuid('mailbox_id')
      .notNull()
      .references(() => mailbox.id, { onDelete: 'cascade' }),
    providerId: text('provider_id').notNull(),
    threadId: text('thread_id'),
    direction: text('direction', { enum: MAIL_DIRECTIONS }).notNull(),
    fromName: text('from_name'),
    fromEmail: text('from_email'),
    toLine: text('to_line'),
    subject: text('subject'),
    excerpt: text('excerpt'),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
    // The message itself says it is a mailing (a newsletter, a notice).
    bulk: boolean('bulk').notNull().default(false),
    // Already counted by the sort. A year whose reading is picked up again sorts only what is new.
    sorted: boolean('sorted').notNull().default(false),
  },
  (t) => [uniqueIndex('list_mail_once').on(t.mailboxId, t.providerId), index('list_mail_by_run').on(t.runId)],
)

export const LIST_KINDS = ['past_client', 'client', 'lead', 'business', 'nobody', 'unsure'] as const
export type ListKind = (typeof LIST_KINDS)[number]
/** What List Builder proposes for one person. Only ever a proposal: her answer decides. */
export type ListProposal = {
  kind: ListKind
  side: 'buyer' | 'seller' | 'both' | null
  businessRole: string | null
  company: string | null
  /** One plain line saying why. */
  why: string
  sure: 'high' | 'medium' | 'low'
  foundBy: string | null
  foundByOther: string | null
}
/** Where a detail came from: a dated email, Google Contacts or the phone file. */
export type DetailFrom = { from: 'email' | 'google' | 'phone' | 'note'; at?: string; subject?: string; /** Build 6: the note a detail was approved from. */ noteId?: string }
export type FoundDetail = {
  id: string
  kind: 'phone' | 'email' | 'address' | 'partner' | 'company'
  value: string
  label?: string
  source: DetailFrom
  status: 'open' | 'added' | 'skipped'
}

export const LIST_BUCKETS = ['person', 'not_contact'] as const
export const LIST_STATES = ['new', 'proposed', 'yes', 'no'] as const
export type ListState = (typeof LIST_STATES)[number]

/**
 * One person or sender List Builder found, in mail, Google Contacts or the
 * phone file. Never a contact by itself: only her answer makes one
 * (shared/src/list/confirm.ts, and a test holds that to be the only way).
 */
export const listPerson = wsSchema.table(
  'list_person',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    name: text('name'),
    // Every address and phone number known for them: how the same person is recognised across sources.
    emails: jsonb('emails').$type<string[]>().notNull().default([]),
    phoneDigits: jsonb('phone_digits').$type<string[]>().notNull().default([]),
    inMail: boolean('in_mail').notNull().default(false),
    inGoogle: boolean('in_google').notNull().default(false),
    inPhone: boolean('in_phone').notNull().default(false),
    inCount: integer('in_count').notNull().default(0),
    outCount: integer('out_count').notNull().default(0),
    firstAt: timestamp('first_at', { withTimezone: true }),
    lastAt: timestamp('last_at', { withTimezone: true }),
    bucket: text('bucket', { enum: LIST_BUCKETS }).notNull().default('person'),
    state: text('state', { enum: LIST_STATES }).notNull().default('new'),
    // The AI has yet to look at this person's mail from this run.
    lookRunId: uuid('look_run_id').references(() => listRun.id, { onDelete: 'set null' }),
    proposal: jsonb('proposal').$type<ListProposal>(),
    details: jsonb('details').$type<FoundDetail[]>().notNull().default([]),
    contactId: uuid('contact_id').references(() => contact.id, { onDelete: 'set null' }),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('list_person_by_state').on(t.workspaceId, t.state, t.bucket), index('list_person_to_look').on(t.lookRunId)],
)

/** For a saved contact: where one detail came from, shown beside it on the contact page. */
export const detailSource = wsSchema.table(
  'detail_source',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contact.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    value: text('value').notNull(),
    source: jsonb('source').$type<DetailFrom>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('detail_source_by_contact').on(t.contactId)],
)

// ---- Lead capture (Build 5) --------------------------------------------------

/**
 * The agent's website, connected through the SunnyDay add-on. One per
 * workspace. The private key is sealed like a mailbox's way in; the add-on
 * signs each submission with it, and SunnyDay never calls the site.
 */
export const siteConnection = wsSchema.table(
  'site_connection',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    sealed: text('sealed').notNull(),
    // The site's own address, as the add-on gave it with its first submission.
    siteUrl: text('site_url'),
    madeAt: timestamp('made_at', { withTimezone: true }).notNull().defaultNow(),
    madeBy: text('made_by'),
    lastReceivedAt: timestamp('last_received_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('site_connection_one').on(t.workspaceId)],
)

export const FORM_DOORS = ['addon', 'notice'] as const
export type FormDoor = (typeof FORM_DOORS)[number]
export type FormAnswer = { label: string; value: string }

/**
 * One website form submission, with every answer. It arrives by the add-on
 * the moment it happens, or is read from the form's notice email when the
 * add-on is down. The same submission is kept once (leads/capture.ts).
 */
export const formSubmission = wsSchema.table(
  'form_submission',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    door: text('door', { enum: FORM_DOORS }).notNull(),
    // The add-on: the site's own entry number. A notice: the mailbox and message it was read from. Kept once.
    entryKey: text('entry_key').notNull(),
    formName: text('form_name').notNull(),
    pageUrl: text('page_url'),
    answers: jsonb('answers').$type<FormAnswer[]>().notNull().default([]),
    personName: text('person_name'),
    personEmail: text('person_email'),
    personPhone: text('person_phone'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    // Waiting for the worker, or taken in (a lead made, or joined to someone already known).
    state: text('state', { enum: ['waiting', 'done'] }).notNull().default('waiting'),
    contactId: uuid('contact_id').references(() => contact.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('form_submission_once').on(t.workspaceId, t.door, t.entryKey), index('form_submission_by_contact').on(t.contactId), index('form_submission_recent').on(t.workspaceId, t.receivedAt)],
)

export const LEAD_KINDS = ['buyer', 'seller', 'relocating', 'home_value', 'plain'] as const
export type LeadKind = (typeof LEAD_KINDS)[number]
export const LEAD_DOORS = ['email', 'form', 'notice'] as const
export type LeadDoor = (typeof LEAD_DOORS)[number]
export const ALERT_STATES = ['waiting', 'opened', 'not_a_lead'] as const
/**
 * What an alert is about. new: a new lead was captured. form_known: someone
 * already in Contacts filled in a website form. form_card: someone with a
 * waiting List Builder card did (their card stays; the alert shows the
 * answers). Only "new" can be answered "Not a lead" (Eric, Nov 28, 2026).
 */
export const ALERT_WHATS = ['new', 'form_known', 'form_card'] as const
export type AlertWhat = (typeof ALERT_WHATS)[number]

/** An alert at the top of Contacts: a new lead, or a website form from someone already known. It waits until she opens it or answers it. */
export const leadAlert = wsSchema.table(
  'lead_alert',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    // Null only for someone with a waiting List Builder card: they are not a contact yet.
    contactId: uuid('contact_id').references(() => contact.id, { onDelete: 'cascade' }),
    what: text('what', { enum: ALERT_WHATS }).notNull().default('new'),
    // The website form this alert is about, when it is about one.
    submissionId: uuid('submission_id').references(() => formSubmission.id, { onDelete: 'set null' }),
    // Who filled the form in, for someone who is not a contact yet.
    personName: text('person_name'),
    kind: text('kind', { enum: LEAD_KINDS }).notNull(),
    // One line on what they want.
    line: text('line').notNull().default(''),
    door: text('door', { enum: LEAD_DOORS }).notNull(),
    // Rule 6: where it came from, in plain words, written at capture and never changed.
    source: text('source').notNull(),
    // The address the lead wrote from: what "Not a lead" keeps as the lesson.
    fromEmail: text('from_email'),
    unsure: boolean('unsure').notNull().default(false),
    state: text('state', { enum: ALERT_STATES }).notNull().default('waiting'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (t) => [index('lead_alert_waiting').on(t.workspaceId, t.state), index('lead_alert_by_contact').on(t.contactId)],
)

/** An incoming message waiting for the Lead Spotter's look. No mail text. The row goes once it has been looked at. */
export const leadCheck = wsSchema.table(
  'lead_check',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    mailMessageId: uuid('mail_message_id')
      .notNull()
      .references(() => mailMessage.id, { onDelete: 'cascade' }),
    // Why it is still waiting: the month's AI limit was reached, or the AI is not switched on.
    pausedWhy: text('paused_why', { enum: ['limit', 'not_ready'] }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('lead_check_once').on(t.mailMessageId), index('lead_check_waiting').on(t.workspaceId, t.createdAt)],
)

/** What "Not a lead" taught, for this workspace only: mail from this address raises no alert again. */
export const leadLesson = wsSchema.table(
  'lead_lesson',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    address: text('address').notNull(),
    contactId: uuid('contact_id').references(() => contact.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('lead_lesson_once').on(t.workspaceId, t.address)],
)

// ---- The SunnyDay Guide (Build 5b) -------------------------------------------

/**
 * A question she chose to send to support: she tapped "Send to support",
 * or No under "Did this help?". Nothing else is ever saved from the Guide,
 * and never the conversation. Her words, so it lives behind the wall like
 * everything else of hers; the support page reads it one workspace at a
 * time (the one named exception beside rule 1).
 */
export const guideQuestion = wsSchema.table(
  'guide_question',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    question: text('question').notNull(),
    /** The screen she was on: "Contacts", "Settings", or "SunnyDay" when it was none of the nine. Never which person. */
    screen: text('screen').notNull(),
    /** "support" or "not_helpful". */
    reason: text('reason').notNull(),
    /** What the Guide had said, in kind: "answer", "no_answer", and so on. Never its words. */
    said: text('said').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('guide_question_when').on(t.workspaceId, t.createdAt)],
)

// ---- Notes, Today and the morning email (Build 6) -----------------------------

/** sorting: waits for the Note Sorter. asking: its facts wait for her Yes or No. filed: every fact has her answer. */
export const NOTE_STATES = ['sorting', 'asking', 'filed'] as const
export type NoteState = (typeof NOTE_STATES)[number]
/** Why a note still waits for the Sorter: the month's AI limit, no key, or the Sorter not switched on yet. */
export const NOTE_PAUSES = ['limit', 'not_ready', 'off'] as const
export type NotePause = (typeof NOTE_PAUSES)[number]

/**
 * A note she typed or spoke. Her words, exactly, and only words: no sound
 * ever reaches SunnyDay. Nothing in it is on anyone's page until she says
 * Yes to a fact (note_fact).
 */
export const note = wsSchema.table(
  'note',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    text: text('text').notNull(),
    /** Who added it: the agent or a helper. Only the agent approves where its facts go. */
    byUserId: text('by_user_id'),
    /** The person whose page she was on when she tapped Note, as a first guess. */
    aboutContactId: uuid('about_contact_id').references(() => contact.id, { onDelete: 'set null' }),
    state: text('state', { enum: NOTE_STATES }).notNull().default('sorting'),
    pausedWhy: text('paused_why', { enum: NOTE_PAUSES }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    filedAt: timestamp('filed_at', { withTimezone: true }),
  },
  (t) => [index('note_by_state').on(t.workspaceId, t.state, t.createdAt)],
)

/** waiting: she has not answered. yes: saved to a person's page. no: saved nowhere. kept: kept as a note on its own, about nobody. */
export const FACT_ANSWERS = ['waiting', 'yes', 'no', 'kept'] as const
export type FactAnswer = (typeof FACT_ANSWERS)[number]

/** One fact from a note, with the person and the part of their page proposed for it. Only ever a proposal until her Yes. */
export const noteFact = wsSchema.table(
  'note_fact',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => note.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    /** The fact in plain words, held to the words of her note. */
    text: text('text').notNull(),
    /** The person proposed, then the person it was filed to. Null: nobody she knows. */
    contactId: uuid('contact_id').references(() => contact.id, { onDelete: 'set null' }),
    /** The name as her note says it, when it names nobody she knows. */
    personName: text('person_name'),
    /** Which part of the page: a key of NOTE_PARTS (notes/rules.ts). */
    part: text('part').notNull(),
    /** For a part that holds one thing (a phone, a date, a family member's name): that thing. */
    value: text('value'),
    /** For the Family part: partner, child, parent or other. */
    relation: text('relation'),
    answer: text('answer', { enum: FACT_ANSWERS }).notNull().default('waiting'),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (t) => [index('note_fact_by_note').on(t.noteId, t.position), index('note_fact_by_contact').on(t.contactId)],
)

/** Today's "Wrote to you": she tapped Done for this person. They return only if they write again after this moment. */
export const todayDone = wsSchema.table(
  'today_done',
  {
    workspaceId: workspaceId(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contact.id, { onDelete: 'cascade' }),
    doneAt: timestamp('done_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.contactId] })],
)

/** sending: being tried. sent: handed to the sender. failed: given up on. skipped: its time had passed (the worker was down). */
export const MORNING_OUTCOMES = ['sending', 'sent', 'failed', 'skipped'] as const
/** One row per workspace per calendar day (her own calendar), so a day's morning email goes once and only once. No words in it. */
export const morningSent = wsSchema.table(
  'morning_sent',
  {
    workspaceId: workspaceId(),
    /** The day by her own calendar, "2026-12-02". */
    day: text('day').notNull(),
    outcome: text('outcome', { enum: MORNING_OUTCOMES }).notNull().default('sending'),
    /** True when the email said "Nothing needs you today." */
    quiet: boolean('quiet').notNull().default(false),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.day] })],
)
