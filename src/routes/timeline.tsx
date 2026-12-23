import { createFileRoute } from '@tanstack/react-router'
import { Notebook } from '../components/Notebook'
export const Route = createFileRoute('/timeline')({
  component: () => <Notebook timeline />,
  head: () => ({ meta: [{ title: 'Timeline · duynhlab' }] }),
})
