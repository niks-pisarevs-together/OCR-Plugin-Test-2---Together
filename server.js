// Simple proxy server to handle Claude API calls for Figma plugin
const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 3001;

// Enable CORS for all routes
app.use(cors({
  origin: '*', // Allow all origins for development
  methods: ['POST', 'GET', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key']
}));

app.use(express.json({ limit: '50mb' })); // Increase limit for base64 images

// Health check endpoint
app.get('/', (req, res) => {
  res.json({ 
    status: 'OCR Proxy Server Running',
    endpoints: ['/ocr'],
    timestamp: new Date().toISOString()
  });
});

// OCR endpoint that forwards requests to Claude API
app.post('/ocr', async (req, res) => {
  console.log('OCR request received at:', new Date().toISOString());
  
  try {
    const { imageData, apiKey } = req.body;
    
    if (!imageData || !apiKey) {
      return res.status(400).json({ 
        error: 'Missing required fields: imageData and apiKey' 
      });
    }

    console.log('Processing image data, size:', imageData.length);

    // Prepare Claude API request
    const claudeRequest = {
      model: 'claude-3-5-sonnet-20241022',
      max_tokens: 4000,
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/jpeg', // Assume JPEG for now
              data: imageData
            }
          },
          {
            type: 'text',
            text: `Analyze this image and extract ALL visible text exactly as it appears. Return ONLY a JSON array with this exact format:

[
  {
    "text": "exact text content here",
    "x": 10,
    "y": 20, 
    "width": 200,
    "height": 30,
    "type": "heading"
  }
]

Rules:
- Extract ALL text, even small text
- x, y, width, height should be pixel coordinates (estimate based on image size)
- type can be: "heading", "paragraph", "caption", "list", "table", "other"
- Be extremely accurate with text content
- Return ONLY the JSON array, no other text`
          }
        ]
      }]
    };

    console.log('Calling Claude API...');

    // Call Claude API
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(claudeRequest)
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Claude API error:', response.status, errorText);
      return res.status(response.status).json({ 
        error: `Claude API error: ${response.status} - ${errorText}` 
      });
    }

    const claudeData = await response.json();
    console.log('Claude API response received');

    // Extract and parse JSON from Claude's response
    const textContent = claudeData.content[0]?.text || '';
    console.log('Claude response preview:', textContent.substring(0, 200) + '...');
    
    // Try to extract JSON array from the response
    const jsonMatch = textContent.match(/\[[\s\S]*?\]/);
    
    if (!jsonMatch) {
      console.error('No JSON array found in Claude response');
      return res.status(500).json({ 
        error: 'Could not parse JSON from Claude response',
        claudeResponse: textContent
      });
    }

    try {
      const extractedData = JSON.parse(jsonMatch[0]);
      console.log('Successfully extracted', extractedData.length, 'text items');
      
      res.json({
        success: true,
        extractedTexts: extractedData,
        processingTime: Date.now(),
        count: extractedData.length
      });

    } catch (parseError) {
      console.error('JSON parse error:', parseError);
      return res.status(500).json({ 
        error: 'Invalid JSON in Claude response',
        claudeResponse: textContent
      });
    }

  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({ 
      error: 'Server error: ' + error.message 
    });
  }
});

// Only listen if not in serverless environment (like Vercel)
if (process.env.NODE_ENV !== 'production') {
  app.listen(PORT, () => {
    console.log(`OCR Proxy Server running on http://localhost:${PORT}`);
    console.log('Ready to process OCR requests from Figma plugin');
  });
}

module.exports = app;
