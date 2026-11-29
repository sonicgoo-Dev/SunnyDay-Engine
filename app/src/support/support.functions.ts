// The support page's one server function. It runs the signed-in check
// like every other, and then the support check: anyone but the support
// sign-in is told the page is not here.
import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { signedInOnly } from '@/auth/auth.functions'
import { supportView } from './support.server'

export const getSupportQuestions = createServerFn({ method: 'GET' })
  .middleware([signedInOnly])
  .handler(async ({ context }) => {
    const questions = await supportView(context.me)
    if (!questions) throw notFound()
    return questions
  })
