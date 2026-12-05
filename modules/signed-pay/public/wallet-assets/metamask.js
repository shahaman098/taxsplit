import { getWallets } from './wallet-standard.js';

const wallets = getWallets();
const button = document.querySelector('#connect-metamask');
const label = button.querySelector('span');
const feedback = document.querySelector('#wallet-feedback');
const status = document.querySelector('#wallet-status');
const install = document.querySelector('#wallet-install');
let connectedWallet;
let stopListening;

const supportsSolana = ({ chains }) => chains?.some((chain) => chain.startsWith('solana:'));

function showStatus(message, showInstall = false) {
  status.textContent = message;
  install.hidden = !showInstall;
  feedback.hidden = false;
}

function clearConnection() {
  stopListening?.();
  stopListening = undefined;
  connectedWallet = undefined;
  label.textContent = 'Connect MetaMask';
  status.removeAttribute('title');
}

function showAccount(accounts) {
  const account = accounts.find(supportsSolana);
  if (!account) {
    clearConnection();
    showStatus('No Solana account is connected. Select one in MetaMask.');
    return;
  }

  const { address } = account;
  label.textContent = 'Disconnect MetaMask';
  showStatus(`MetaMask connected · ${address.slice(0, 6)}…${address.slice(-4)} · Questions use the demo wallet.`);
  status.title = address;
}

button.addEventListener('click', async () => {
  button.disabled = true;

  try {
    if (connectedWallet) {
      const disconnect = connectedWallet.features['standard:disconnect'];
      await disconnect?.disconnect();
      clearConnection();
      showStatus('MetaMask disconnected from this page.');
      return;
    }

    const wallet = wallets.get().find((provider) =>
      provider.name === 'MetaMask' && supportsSolana(provider) && provider.features['standard:connect']);
    if (!wallet) {
      showStatus('Open this page in a browser with the MetaMask extension to connect a Solana account.', true);
      return;
    }

    showStatus('Approve the connection in MetaMask.');
    const { accounts } = await wallet.features['standard:connect'].connect();
    connectedWallet = wallet;
    stopListening = wallet.features['standard:events']?.on('change', ({ accounts: nextAccounts }) => {
      if (nextAccounts) showAccount(nextAccounts);
    });
    showAccount(accounts);
  } catch (error) {
    showStatus(error?.code === 4001 ? 'MetaMask connection cancelled.' : 'MetaMask could not complete the request. Check the extension and try again.');
  } finally {
    button.disabled = false;
  }
});
