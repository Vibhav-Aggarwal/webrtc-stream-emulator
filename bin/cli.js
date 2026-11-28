#!/usr/bin/env node

/**
 * WebRTC Synthetic Media Stream Emulator CLI
 * Entry point: webrtc-stream-emulator / wse
 */

const { CdpClient } = require('../lib/cdp-client');
const { Payloads } = require('../lib/payloads');

function printUsage() {
  console.log(`
WebRTC Stream Emulator (wse) - Zero-Extension Synthetic Media Injection via CDP

Usage:
  wse [command] [options]

Commands:
  list                 List all open browser pages and active targets
  freeze               Capture current video frame and stream as persistent synthetic keyframe
  loop [seconds]       Record N seconds (default: 8) from camera and stream as continuous loop
  restore              Rollback to live hardware camera MediaStreamTrack
  stats                Inspect active RTCPeerConnection instances and outbound-rtp metrics

Options:
  -H, --host <ip>      Remote debugging host (default: 127.0.0.1)
  -p, --port <port>    Remote debugging port (default: 9334)
  -t, --target <str>   Filter target page by URL or title substring
  -h, --help           Show this help message
  -v, --version        Show version

Examples:
  wse list --port 9334
  wse freeze --target meet.google.com
  wse loop 10 --target zoom.us
  wse restore --target innerengineering
  wse stats --host 100.64.0.3 --port 9334
`);
}

function parseArgs(args) {
  const options = {
    command: 'help',
    host: '127.0.0.1',
    port: 9334,
    target: '',
    duration: 8
  };

  const positional = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      return { ...options, command: 'help' };
    } else if (arg === '-v' || arg === '--version') {
      return { ...options, command: 'version' };
    } else if (arg === '-H' || arg === '--host') {
      options.host = args[++i];
    } else if (arg === '-p' || arg === '--port') {
      options.port = parseInt(args[++i], 10);
    } else if (arg === '-t' || arg === '--target') {
      options.target = args[++i];
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    }
  }

  if (positional.length > 0) {
    options.command = positional[0];
    if (positional[1] && !isNaN(parseInt(positional[1], 10))) {
      options.duration = parseInt(positional[1], 10);
    }
  }

  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.command === 'help') {
    printUsage();
    process.exit(0);
  }

  if (options.command === 'version') {
    const pkg = require('../package.json');
    console.log(`v${pkg.version}`);
    process.exit(0);
  }

  const client = new CdpClient({ host: options.host, port: options.port });

  try {
    if (options.command === 'list') {
      console.log(`Connecting to CDP at http://${options.host}:${options.port}...`);
      const targets = await client.listTargets();
      console.log(`\nFound ${targets.length} target(s):`);
      targets.forEach((t, i) => {
        const typeStr = `[${t.type}]`.padEnd(10);
        console.log(`  ${i + 1}. ${typeStr} ${(t.title || 'Untitled').slice(0, 45).padEnd(47)} ${t.url || ''}`);
      });
      process.exit(0);
    }

    // Commands requiring an active target
    console.log(`Locating target (filter: "${options.target || 'any'}") on ${options.host}:${options.port}...`);
    const target = await client.findTarget(options.target);
    if (!target) {
      console.error(`Error: No matching browser page found for filter: "${options.target}". Use "wse list" to see available pages.`);
      process.exit(1);
    }

    console.log(`Attached to target: "${target.title}" (${target.url})`);
    await client.connect(target);

    // Get RTCPeerConnection prototype object
    const pcProtoId = await client.queryObjects('RTCPeerConnection.prototype');

    if (options.command === 'freeze') {
      console.log('Injecting synthetic static keyframe into WebRTC pipeline...');
      const res = await client.callFunctionOn(pcProtoId, Payloads.freezeTrack);
      const val = res.result.value;
      if (val && val.ok) {
        console.log(`SUCCESS: Synthetic track active on ${val.replacedSenders} sender(s) [${val.width}x${val.height}]. Hardware encoder keepalive running.`);
      } else {
        console.error('Failed to freeze track:', val ? val.error : res);
      }
    } else if (options.command === 'loop') {
      console.log(`Recording ${options.duration}-second temporal sample buffer from live camera...`);
      const res = await client.callFunctionOn(pcProtoId, Payloads.loopTrack(options.duration));
      const val = res.result.value;
      if (val && val.ok) {
        console.log(`SUCCESS: Synthetic video loop active (${val.duration}s clip, ${Math.round(val.blobSize / 1024)} KB) [${val.videoWidth}x${val.videoHeight}]. Infinite cyclic stream active.`);
      } else {
        console.error('Failed to start video loop:', val ? val.error : res);
      }
    } else if (options.command === 'restore') {
      console.log('Rolling back synthetic stream to live hardware camera...');
      const res = await client.callFunctionOn(pcProtoId, Payloads.restoreTrack);
      const val = res.result.value;
      if (val && val.ok) {
        console.log(`SUCCESS: Live hardware track restored on ${val.restoredSenders} sender(s) ("${val.trackLabel}").`);
      } else {
        console.error('Failed to restore live track:', val ? val.error : res);
      }
    } else if (options.command === 'stats') {
      console.log('Querying RTCPeerConnection outbound stats...');
      const res = await client.callFunctionOn(pcProtoId, Payloads.queryStats);
      const val = res.result.value;
      if (Array.isArray(val) && val.length > 0) {
        val.forEach(peer => {
          console.log(`\nPeer Connection [${peer.peerIndex}]:`);
          peer.outbound.forEach(ob => {
            console.log(`  - Track [${ob.frameWidth}x${ob.frameHeight}]: framesSent=${ob.framesSent}, bytesSent=${(ob.bytesSent / 1024).toFixed(1)} KB, fps=${ob.framesPerSecond || 'active'}, limitReason=${ob.qualityLimitationReason || 'none'}`);
          });
        });
      } else {
        console.log('No active outbound video RTP streams detected on this target.');
      }
    } else {
      console.error(`Unknown command: "${options.command}". Run "wse --help" for usage.`);
    }

    client.close();
  } catch (err) {
    console.error(`Runtime Error: ${err.message}`);
    client.close();
    process.exit(1);
  }
}

main();
