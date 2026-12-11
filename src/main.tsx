import { render } from 'preact';
import { App } from './ui/App';
import { keepPageAtTop } from './iosViewport';
import './styles.css';

keepPageAtTop();
render(<App />, document.getElementById('app')!);
