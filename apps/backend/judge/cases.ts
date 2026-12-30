type Suite = { contract: string; cases: [unknown[], number][] };

// Inputs are positional arguments. Expected outputs never enter the guest runtime.
export const suites: Record<string, Suite> = {
  dsa_0062: { contract: "solve(nums) → largest number in a nonempty array", cases: [
    [[[2,9,3]],9], [[[-4,-1,-7]],-1], [[[0]],0], [[[8,8]],8],
  ] },
  dsa_0072: { contract: "solve(bits) → longest run of consecutive ones", cases: [
    [[[1,1,0,1]],2], [[[0,0]],0], [[[1]],1], [[[0,1,1,1]],3],
  ] },
  dsa_0079: { contract: "solve(nums) → maximum sum of a nonempty contiguous subarray", cases: [
    [[[-2,1,-3,4,-1,2,1,-5,4]],6], [[[-5,-2]],-2], [[[8]],8], [[[1,0,2]],3],
  ] },
  dsa_0085: { contract: "solve(nums) → length of the longest consecutive integer sequence, ignoring order", cases: [
    [[[100,4,200,1,3,2]],4], [[[]],0], [[[1,2,2,3]],3], [[[-1,1,0]],3],
  ] },
  dsa_0103: { contract: "solve(sorted, x) → first index with value >= x, or array length", cases: [
    [[[1,2,2,4],2],1], [[[],2],0], [[[1,2],3],2], [[[1,4],2],1],
  ] },
  dsa_0104: { contract: "solve(sorted, x) → first index with value > x, or array length", cases: [
    [[[1,2,2,4],2],3], [[[],2],0], [[[1,2],2],2], [[[1,4],0],0],
  ] },
  dsa_0115: { contract: "solve(n) → floor of the square root of nonnegative integer n", cases: [
    [[0],0], [[1],1], [[24],4], [[25],5], [[9999],99],
  ] },
  dsa_0253: { contract: "solve(s) → length of longest substring without repeated characters", cases: [
    [[""],0], [["abba"],2], [["abcabcbb"],3], [["aaaa"],1], [["pwwkew"],3],
  ] },
  dsa_0254: { contract: "solve(bits, k) → longest run of ones after flipping at most k zeros", cases: [
    [[[1,0,1],1],3], [[[0,0],0],0], [[[0,0,1,1,0],1],3], [[[1],0],1],
  ] },
  dsa_0405: { contract: "solve(n) → ways to climb n stairs taking one or two steps", cases: [
    [[1],1], [[2],2], [[4],5], [[10],89], [[20],10946],
  ] },
  dsa_0427: { contract: "solve(a, b) → length of longest common subsequence of two strings", cases: [
    [["abcde","ace"],3], [["","ab"],0], [["aaa","aa"],2], [["abc","def"],0],
  ] },
  dsa_0443: { contract: "solve(nums) → length of longest strictly increasing subsequence", cases: [
    [[[10,9,2,5,3,7,101,18]],4], [[[2,2,2]],1], [[[]],0], [[[-1,0,1]],3],
  ] },
};

export type TestReport = { questionId: string; passed: number; total: number; errors: number; example?: string };
