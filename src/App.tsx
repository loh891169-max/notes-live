import { useHashRoute } from './lib/router';
import { LibraryScreen } from './components/LibraryScreen';
import { NotebookScreen } from './components/notebook/NotebookScreen';

export function App() {
  const notebookId = useHashRoute();
  return notebookId ? <NotebookScreen key={notebookId} notebookId={notebookId} /> : <LibraryScreen />;
}
