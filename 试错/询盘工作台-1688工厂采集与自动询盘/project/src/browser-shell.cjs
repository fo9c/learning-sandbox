const locationInput = document.getElementById('location');
const notice = document.getElementById('notice');
const defaultNotice = notice.textContent;
const action = async name => {
  const buttons = [...document.querySelectorAll('button')];
  buttons.forEach(button => button.disabled = true);
  try {
    const result = await window.browserControls.action(name, locationInput.value);
    if (['check-login', 'collect-current'].includes(name) && result?.detail) { notice.textContent = result.detail; notice.title = result.detail; }
  }
  catch (error) { document.getElementById('notice').textContent = error.message.replace(/^Error invoking remote method[^:]+: /, ''); }
  finally { buttons.forEach(button => button.disabled = false); }
};
document.querySelectorAll('button').forEach(button => button.addEventListener('click', () => action(button.dataset.action)));
locationInput.addEventListener('keydown', event => { if (event.key === 'Enter') action('navigate'); });
window.browserControls.onLocation(value => {
  if (document.activeElement !== locationInput) locationInput.value = value.url;
  document.getElementById('version').textContent = value.version ? `v${value.version}` : '';
  notice.textContent = value.detail || defaultNotice;
  notice.title = notice.textContent;
});
