/**
 * WebRTC Synthetic Media Payloads executed within target page context.
 */

const Payloads = {
  // Query all active RTCPeerConnection instances and their sender states
  queryPeerConnections: `async function() {
    const pcs = this;
    const results = [];
    for (let i = 0; i < pcs.length; i++) {
      const pc = pcs[i];
      let senders = [];
      if (pc && pc.getSenders) {
        senders = pc.getSenders().map(s => ({
          kind: s.track ? s.track.kind : null,
          label: s.track ? s.track.label : null,
          readyState: s.track ? s.track.readyState : null,
          enabled: s.track ? s.track.enabled : null
        }));
      }
      results.push({
        index: i,
        connectionState: pc.connectionState,
        iceConnectionState: pc.iceConnectionState,
        signalingState: pc.signalingState,
        senders
      });
    }
    return results;
  }`,

  // Freeze live track into a persistent synthetic keyframe with continuous compositor keepalive
  freezeTrack: `async function() {
    const pcs = this;
    const videos = Array.from(document.querySelectorAll('video'));
    // Select the video element associated with the participant stream (usually 2nd video or one with srcObject)
    const v = videos.find(vid => vid.srcObject && vid.srcObject.getVideoTracks().length > 0) || videos[1] || videos[0];
    if (!v) return { ok: false, error: 'No video element with active track found' };

    const w = v.videoWidth || 160;
    const h = v.videoHeight || 120;

    // 1. Capture snapshot
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = w;
    snapCanvas.height = h;
    const snapCtx = snapCanvas.getContext('2d');
    snapCtx.drawImage(v, 0, 0, w, h);
    const imgData = snapCtx.getImageData(0, 0, w, h);

    // 2. Setup persistent streaming canvas
    let canvas = document.getElementById('__wse_stream_canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = '__wse_stream_canvas';
      canvas.width = w;
      canvas.height = h;
      canvas.style.position = 'fixed';
      canvas.style.left = '-9999px';
      canvas.style.top = '-9999px';
      canvas.style.opacity = '0';
      canvas.style.pointerEvents = 'none';
      document.body.appendChild(canvas);
    }
    const ctx = canvas.getContext('2d');
    ctx.putImageData(imgData, 0, 0);

    // Cancel old loops
    if (window.__wseAnimId) cancelAnimationFrame(window.__wseAnimId);
    if (window.__wseInterval) clearInterval(window.__wseInterval);

    // Keepalive loop: microscopic alpha toggle prevents encoder sleeping/blackout
    let toggle = 0;
    function renderLoop() {
      ctx.putImageData(imgData, 0, 0);
      toggle = (toggle + 1) % 2;
      ctx.fillStyle = toggle ? 'rgba(255,255,255,0.01)' : 'rgba(0,0,0,0.01)';
      ctx.fillRect(0, 0, 1, 1);
      window.__wseAnimId = requestAnimationFrame(renderLoop);
    }
    renderLoop();

    // 3. Capture stream and swap track
    const stream = canvas.captureStream(25);
    const frozenTrack = stream.getVideoTracks()[0];
    window.__wseFrozenTrack = frozenTrack;

    let replacedCount = 0;
    for (const pc of pcs) {
      if (pc && pc.getSenders) {
        for (const sender of pc.getSenders()) {
          if (sender.track && sender.track.kind === 'video') {
            if (!window.__wseOriginalTrack) {
              window.__wseOriginalTrack = sender.track;
            }
            await sender.replaceTrack(frozenTrack);
            replacedCount++;
          }
        }
      }
    }

    if (v) {
      v.srcObject = stream;
      v.play().catch(() => {});
    }

    return {
      ok: true,
      mode: 'freeze',
      replacedSenders: replacedCount,
      width: w,
      height: h
    };
  }`,

  // Record an N-second sample buffer and loop it indefinitely through canvas stream
  loopTrack: (durationSec = 8) => `async function() {
    try {
      let stream;
      if (window.__wseLiveTrack && window.__wseLiveTrack.readyState === 'live') {
        stream = new MediaStream([window.__wseLiveTrack]);
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
        window.__wseLiveTrack = stream.getVideoTracks()[0];
      }

      // Record temporal sample buffer
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };

      const recordDone = new Promise(resolve => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });

      recorder.start(100);
      await new Promise(r => setTimeout(r, ${durationSec} * 1000));
      recorder.stop();
      const videoBlob = await recordDone;
      const videoUrl = URL.createObjectURL(videoBlob);

      // Setup offscreen loop player
      let loopVid = document.getElementById('__wse_loop_video');
      if (!loopVid) {
        loopVid = document.createElement('video');
        loopVid.id = '__wse_loop_video';
        loopVid.muted = true;
        loopVid.loop = true;
        loopVid.playsInline = true;
        loopVid.style.display = 'none';
        document.body.appendChild(loopVid);
      }
      loopVid.src = videoUrl;
      await loopVid.play();

      // Setup or attach to canvas stream
      let canvas = document.getElementById('__wse_stream_canvas');
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = '__wse_stream_canvas';
        canvas.width = loopVid.videoWidth || 160;
        canvas.height = loopVid.videoHeight || 120;
        canvas.style.position = 'fixed';
        canvas.style.left = '-9999px';
        canvas.style.top = '-9999px';
        document.body.appendChild(canvas);
      }

      const ctx = canvas.getContext('2d');
      if (window.__wseAnimId) cancelAnimationFrame(window.__wseAnimId);

      function videoLoopTick() {
        if (!loopVid.paused) {
          ctx.drawImage(loopVid, 0, 0, canvas.width, canvas.height);
        }
        window.__wseAnimId = requestAnimationFrame(videoLoopTick);
      }
      videoLoopTick();

      // If track has not been replaced yet on active peer connections, replace now
      if (!window.__wseFrozenTrack || window.__wseFrozenTrack.readyState !== 'live') {
        const syntheticStream = canvas.captureStream(25);
        window.__wseFrozenTrack = syntheticStream.getVideoTracks()[0];
        const pcs = this;
        for (const pc of pcs) {
          if (pc && pc.getSenders) {
            for (const sender of pc.getSenders()) {
              if (sender.track && sender.track.kind === 'video') {
                if (!window.__wseOriginalTrack) {
                  window.__wseOriginalTrack = sender.track;
                }
                await sender.replaceTrack(window.__wseFrozenTrack);
              }
            }
          }
        }
      }

      return {
        ok: true,
        mode: 'loop',
        duration: ${durationSec},
        blobSize: videoBlob.size,
        videoWidth: loopVid.videoWidth,
        videoHeight: loopVid.videoHeight
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }`,

  // Rollback to live hardware camera
  restoreTrack: `async function() {
    if (window.__wseAnimId) cancelAnimationFrame(window.__wseAnimId);
    const pcs = this;
    let track = window.__wseOriginalTrack;

    if (!track || track.readyState === 'ended') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        track = stream.getVideoTracks()[0];
        window.__wseLiveTrack = track;
      } catch (err) {
        return { ok: false, error: 'Could not acquire fresh hardware track: ' + err.message };
      }
    }

    let restoredCount = 0;
    for (const pc of pcs) {
      if (pc && pc.getSenders) {
        for (const sender of pc.getSenders()) {
          if (sender.track && sender.track.kind === 'video') {
            await sender.replaceTrack(track);
            restoredCount++;
          }
        }
      }
    }

    const videos = Array.from(document.querySelectorAll('video'));
    const v = videos.find(vid => vid.srcObject) || videos[1] || videos[0];
    if (v) {
      v.srcObject = new MediaStream([track]);
      v.play().catch(() => {});
    }

    return {
      ok: true,
      mode: 'restored',
      restoredSenders: restoredCount,
      trackLabel: track.label
    };
  }`,

  // Query RTP Outbound transmission stats
  queryStats: `async function() {
    const pcs = this;
    const allStats = [];
    for (let i = 0; i < pcs.length; i++) {
      const pc = pcs[i];
      if (!pc || !pc.getStats) continue;
      const stats = await pc.getStats();
      const outbound = [];
      stats.forEach(report => {
        if (report.type === 'outbound-rtp' && report.kind === 'video') {
          outbound.push({
            id: report.id,
            framesSent: report.framesSent,
            bytesSent: report.bytesSent,
            framesPerSecond: report.framesPerSecond,
            frameWidth: report.frameWidth,
            frameHeight: report.frameHeight,
            qualityLimitationReason: report.qualityLimitationReason
          });
        }
      });
      if (outbound.length > 0) {
        allStats.push({ peerIndex: i, outbound });
      }
    }
    return allStats;
  }`
};

module.exports = { Payloads };
