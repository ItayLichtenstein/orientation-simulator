// The label font without its table of letter pairs (3 MB): it only moves some letters of a label by a pixel, and the drone
// picture has no labels
module.exports = source => {
	return JSON.stringify({...JSON.parse(source), kernings: []});
};
