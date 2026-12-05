import ping from './ping';
import log from './log';
import clear from './clear';
import inputConfirm from './input-confirm';
import outputGrid from './output-grid';
import window from './window';
import outputText from './output-text';
import inputText from './input-text';
import inputButtons from './input-buttons';
import outputProgress from './output-progress';
import inputCheckboxes from './input-checkboxes';
import inputRadioboxes from './input-radioboxes';
import inputSelectRecord from './input-selectRecord';
import inputDate from './input-date';
import inputSelect from './inline-select';
import inputGrid from './input-grid';
import viewReady from './view-ready';
import script from './script';
import onConsole from './on-console';
import offConsole from './off-console';
import output from './output';
import inlineConfirm from './inline-confirm';
import inlineText from './inline-text';
import inlineDate from './inline-date';
import fileOpen from './file-open';
import fileSave from './file-save';
import fileOpenFolder from './file-openFolder';
import fileShowOpen from './file-showOpen';
import fileShowSave from './file-showSave';
import fileShowOpenFolder from './file-showOpenFolder';
import fileExists from './file-exists';

const commands = {
    ping,
    log,
    clear,
    inputConfirm,
    outputGrid,
    window,
    outputText,
    inputText,
    inputButtons,
    outputProgress,
    inputCheckboxes,
    inputRadioboxes,
    inputSelectRecord,
    inputDate,
    inputGrid,
    viewReady,
    script,
    onConsole,
    offConsole,
    output,
    inputSelect,
    inlineConfirm,
    inlineText,
    inlineDate,
    fileOpen,
    fileSave,
    fileOpenFolder,
    fileShowOpen,
    fileShowSave,
    fileShowOpenFolder,
    fileExists,
}

export default commands;
