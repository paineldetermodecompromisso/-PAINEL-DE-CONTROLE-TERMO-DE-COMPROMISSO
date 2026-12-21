(function(){
  if(window.__CHAT_AUDIO_UNLOCKER__)return;
  const audio=new Audio("/chat/assets/spy-alert-ui-sounds.mp3");
  audio.preload="auto";
  audio.volume=.85;
  let unlocked=false,unlocking=false,pending=false;
  function restoreAudio(volume){audio.volume=volume;try{audio.pause();audio.currentTime=0;}catch(_){}}
  function playNow(){
    if(!unlocked){pending=true;return false;}
    if(!audio.paused)return true;
    try{
      audio.currentTime=0;
      const playback=audio.play();
      if(playback&&typeof playback.catch==="function")playback.catch(error=>{
        pending=true;
        if(error&&error.name==="NotAllowedError")unlocked=false;
      });
      return true;
    }catch(error){
      pending=true;
      if(error&&error.name==="NotAllowedError")unlocked=false;
      return false;
    }
  }
  function flushPending(){
    if(!pending||!unlocked)return false;
    pending=false;
    return playNow();
  }
  function requestPlay(){
    pending=true;
    if(!unlocked)return false;
    return flushPending();
  }
  function unlock(){
    if(unlocked||unlocking)return;
    unlocking=true;
    const previousVolume=audio.volume;
    audio.volume=0;
    let playback;
    try{playback=audio.play();}
    catch(_){restoreAudio(previousVolume);unlocking=false;return;}
    const finish=()=>{
      restoreAudio(previousVolume);
      unlocked=true;
      unlocking=false;
      flushPending();
    };
    if(playback&&typeof playback.then==="function"){
      playback.then(finish).catch(()=>{
        restoreAudio(previousVolume);
        unlocking=false;
      });
    }else finish();
  }
  document.addEventListener("click",unlock,{capture:true});
  document.addEventListener("keydown",unlock,{capture:true});
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible")flushPending();
  });
  window.__CHAT_AUDIO_UNLOCKER__={
    audio,unlock,requestPlay,flushPending,
    clearPending(){pending=false;},
    isUnlocked(){return unlocked;},
    hasPending(){return pending;}
  };
})();
