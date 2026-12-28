// Only in the separate test extension: the person enters the preview address this extension opens.
const roseTestTarget=()=>RoseCaptureTarget.origin(localStorage.getItem('rose-test-address')||'');
(()=>{
 const field=document.getElementById('test-address'),status=document.getElementById('test-status');
 const show=()=>{const to=roseTestTarget();status.textContent=RoseCaptureTarget.isPreview(to)?'Captures open the preview '+new URL(to).hostname:'No Amanda Rose preview address entered. Captures open the LIVE site.'};
 field.value=localStorage.getItem('rose-test-address')||'';
 field.oninput=()=>{localStorage.setItem('rose-test-address',field.value.trim().slice(0,300));show()};show();
})();
