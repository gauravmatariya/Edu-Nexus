Start-Process -FilePath 'node' -ArgumentList 'backend/server.js' -RedirectStandardOutput 'node_test.log' -RedirectStandardError 'node_test.log' -PassThru
Start-Sleep -Seconds 5
# Now trigger a request directly to the proxy using a node script
node -e "
const axios = require('axios');
const http = require('http');

// create a dummy server to capture the outgoing request from Node proxy!
// This avoids needing to run Python
const dummyPython = http.createServer((req, res) => {
    console.log('PYTHON INCOMING: ' + req.method + ' ' + req.url);
    res.writeHead(404);
    res.end(JSON.stringify({detail: 'Not Found'}));
});
dummyPython.listen(8000, () => {
    // send request to node proxy
    const axiosReq = require('axios');
    axiosReq.post('http://localhost:5000/api/chat/message', {
        message: 'hello',
        sessionId: null,
        workspaceContext: null
    }, {
        headers: {
            'Authorization': 'Bearer test'
        }
    }).catch(err => {
        console.log('NODE PROXY ERROR RESPONSE');
        process.exit(0);
    });
});
" >> node_test.log 2>&1
