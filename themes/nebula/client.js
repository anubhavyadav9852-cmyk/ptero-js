/* Nebula theme - client JS: optional wallpaper + Login/Register switch. Safe: does nothing if anything is missing. */
(function(){
  try{
    var base=(document.currentScript&&document.currentScript.src||'').replace(/client\.js.*$/,'');
    /* wallpaper: if assets/bg.jpg exists it is used on every page */
    var img=new Image();
    img.onload=function(){document.documentElement.style.setProperty('--nb-bg-img','url("'+img.src+'")');document.body.classList.add('nb-bg-img')};
    img.src=base+'assets/bg.jpg';
  }catch(e){}
  function toast(t){var d=document.createElement('div');d.className='nb-toast';d.textContent=t;document.body.appendChild(d);setTimeout(function(){d.remove()},4000)}
  function addSwitch(){
    try{
      if(!/\/auth\/login/.test(location.pathname))return;
      var h=document.querySelector('[class*="LoginFormContainer___StyledH"]');
      if(!h||document.querySelector('.nb-switch'))return;
      var s=document.createElement('div');s.className='nb-switch';
      s.innerHTML='<a class="on">Login</a><a>Register</a>';
      s.lastChild.addEventListener('click',function(){
        if(window.NebulaRegisterUrl){location.href=window.NebulaRegisterUrl;return}
        toast('Self-registration is not enabled on this panel. Ask the admin to create your account.');
      });
      h.parentNode.insertBefore(s,h);
    }catch(e){}
  }
  new MutationObserver(addSwitch).observe(document.documentElement,{childList:true,subtree:true});
  addSwitch();
})();
