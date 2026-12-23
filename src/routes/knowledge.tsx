import { createFileRoute } from '@tanstack/react-router'
import { Notebook } from '../components/Notebook'
export const Route = createFileRoute('/knowledge')({
  component: () => <Notebook />,
  head: () => ({ meta: [{ title: 'Knowledge · duynhlab' }] }),
})
