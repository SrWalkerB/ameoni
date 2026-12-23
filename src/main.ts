import './style.css';
import { carrega } from './jogo';
import { Menu } from './menu';

const menu = new Menu(), Q = new URLSearchParams(location.search);
carrega(v => menu.barra(v)).then(g => { menu.liga(g); if (!Q.has('teste')) g.loop(); }).catch(e => { console.error(e); menu.falha('Não foi possível carregar o jogo. Recarregue a página; se continuar, confira se o navegador tem WebGL 2.'); });
